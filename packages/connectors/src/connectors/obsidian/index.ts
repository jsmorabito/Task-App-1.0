import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { watch } from 'chokidar';
import type {
  Connector,
  ConnectorContext,
  ConnectorIssue,
  IssuePatch,
  NewIssue,
} from '../../types';
import { embeddedFiles, mentionedFiles, referencedImages } from './images';
import { merge3, patchFrom } from './merge';
import {
  fileNameFor,
  noteFields,
  parseNote,
  renderNote,
  snapshotOf,
  type ImageFiles,
  type ParsedNote,
  type Snapshot,
} from './note';

/**
 * Two-way sync between issues and Markdown notes in one folder of an Obsidian vault.
 *
 *   TSK-12 Read the paper.md      ← id, status, priority, due, labels in frontmatter; description is the body
 *
 * The app is the record and the vault is a live mirror. Rules that keep it safe:
 *  - Deleting a note never deletes an issue. Deleting an issue moves its note to the vault's .trash.
 *  - A note is only rewritten when it actually differs, so the watcher and the DB listener can't
 *    feed each other; every write is atomic and skipped if the note changed while we worked.
 *  - A note with broken frontmatter is left completely alone.
 *  - Edits made on both sides are merged per field against the state at the last sync.
 *  - An image file is only read for an embed written in the note. One that came in with the issue's
 *    text stays text: a webhook or a colleague must not be able to name a private file and get it.
 */

/** Where a synced issue's note lives (relative to the sync folder) and what both looked like last time. */
type FileState = {
  path: string;
  base: Snapshot | null;
  /** Embeds written in the note that aren't an image of the app (yet); they are tried again each sync. */
  missing?: string[];
};

/** The file of one of the app's images. */
type ImageState = {
  /** What an embed calls it. */
  link: string;
  /** Relative to the vault. */
  path: string;
  /** Written by the sync: a copy, never read back. Otherwise the user's own file. */
  copy: boolean;
  /** The file's contents when it was uploaded: another image can take over a name like `image.png`. */
  hash?: string;
};

/** Where the sync writes images, in the sync folder. */
const ATTACHMENTS = 'attachments';
const IMAGE_FILE = /\.(?:png|jpe?g|webp|gif)$/i;
/** More than the app takes; not read. */
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

type NoteVersion = { mtimeMs: number; size: number };

class FileChangedError extends Error {}

const ISSUE_IDENTIFIER = /^[A-Za-z][A-Za-z0-9]*-\d+$/;

type Running = {
  stop(): Promise<void>;
  rescan(): Promise<void>;
};

const hashOf = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

async function isFile(path: string) {
  return stat(path).then(
    (s) => s.isFile(),
    () => false,
  );
}

/** Every image below `dir`, without hidden folders (Obsidian's settings and trash). */
async function imagesBelow(dir: string): Promise<string[]> {
  const found: string[] = [];
  // A folder that can't be read has no images to offer; the note's text still syncs.
  for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    if (entry.name.startsWith('.')) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...(await imagesBelow(full)));
    else if (entry.isFile() && IMAGE_FILE.test(entry.name)) found.push(full);
  }
  return found;
}

async function exists(path: string) {
  return stat(path).then(
    () => true,
    () => false,
  );
}

/** In the sync folder: the id of the workspace its notes belong to. */
const OWNER_FILE = '.task-app-workspace';

/** The id of the workspace this very folder is marked for, if any. */
async function ownerOf(dir: string): Promise<string | null> {
  try {
    return (await readFile(join(dir, OWNER_FILE), 'utf8')).trim() || null;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}

/** Every note below `dir`, leaving out subfolders that are another workspace's sync folder. */
async function walk(dir: string, workspaceId: string): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (((await ownerOf(full)) ?? workspaceId) === workspaceId)
        found.push(...(await walk(full, workspaceId)));
    } else if (entry.isFile() && entry.name.endsWith('.md')) found.push(full);
  }
  return found;
}

/**
 * Takes the folder for this workspace, marking it, or says why it may not be synced. Two workspaces can
 * both have a TSK-12, so notes left by one would be merged into the other's issues.
 *
 * Issue notes in an unmarked folder are from before there were markers, when only the first workspace
 * could sync, or their marker got lost (a copy that skipped hidden files). So only the first workspace may
 * take them, and only if most are where its last sync left them.
 */
async function claimFolder(
  vault: string,
  folder: string,
  workspace: ConnectorContext['workspace'],
  files: Record<string, FileState>,
): Promise<string | null> {
  const marker = join(folder, OWNER_FILE);
  if ((await ownerOf(folder)) === workspace.id) return null;
  // Its own folder, or one around it, whose sync would go through this one too.
  for (let dir = folder; dir !== vault; dir = dirname(dir)) {
    if (((await ownerOf(dir)) ?? workspace.id) !== workspace.id) {
      return (
        `${dir} has another workspace's notes. Set OBSIDIAN_FOLDER to a folder outside it, or ` +
        'OBSIDIAN_WORKSPACE back to that workspace'
      );
    }
  }

  const tracked = new Set(Object.values(files).map((f) => f.path));
  let notes = 0;
  let known = 0;
  for (const path of await walk(folder, workspace.id)) {
    const parsed = parseNote(await readFile(path, 'utf8'));
    if (parsed.ok && !ISSUE_IDENTIFIER.test(String(parsed.data.id ?? '').trim())) continue;
    notes++;
    if (tracked.has(relative(folder, path))) known++;
  }
  if (notes > 0 && !(workspace.isFirst && known * 2 > notes)) {
    return (
      `${folder} has notes that may be another workspace's. Set OBSIDIAN_FOLDER to another folder, or ` +
      `check OBSIDIAN_WORKSPACE. If they are this workspace's, put ${workspace.id} in ${marker}`
    );
  }
  await writeFile(marker, `${workspace.id}\n`, 'utf8');
  return null;
}

async function startObsidian(ctx: ConnectorContext): Promise<Running | null> {
  const setting = ctx.env.OBSIDIAN_VAULT_PATH?.trim();
  if (!setting) {
    ctx.setStatus({
      state: 'disabled',
      detail: 'Set OBSIDIAN_VAULT_PATH on the machine that has your vault to enable',
    });
    return null;
  }
  const fail = (detail: string) => {
    ctx.setStatus({ state: 'error', detail });
    return null;
  };

  const vault = resolve(setting.replace(/^~(?=\/|$)/, homedir()));
  const folder = resolve(vault, ctx.env.OBSIDIAN_FOLDER?.trim() || 'Tasks');
  const inside = relative(vault, folder);
  if (!inside || inside.startsWith('..') || isAbsolute(inside)) {
    return fail('OBSIDIAN_FOLDER must be a subfolder inside the vault');
  }
  // Refuse to write into a directory that merely looks like a vault path.
  if (!(await exists(join(vault, '.obsidian')))) {
    return fail(`${vault} isn't an Obsidian vault (no .obsidian folder)`);
  }
  await mkdir(folder, { recursive: true });

  const saved = (await ctx.getState()).config as {
    files?: Record<string, FileState>;
    images?: Record<string, ImageState>;
  };
  const files: Record<string, FileState> = saved.files ?? {};
  /** By image id. */
  const images: Record<string, ImageState> = saved.images ?? {};
  const refusal = await claimFolder(vault, folder, ctx.workspace, files);
  if (refusal) return fail(refusal);
  let lastError: string | null = null;

  const abs = (path: string) => join(folder, path);
  const rel = (path: string) => relative(folder, path);

  const reportActive = () =>
    ctx.setStatus({
      state: 'active',
      detail:
        `${Object.keys(files).length} issues synced with ${folder}` +
        (lastError ? ` · last error: ${lastError}` : ''),
    });

  // ── persistence: the id → note mapping and last-synced snapshots ─────────────
  let persistTimer: NodeJS.Timeout | undefined;
  const persist = () => {
    clearTimeout(persistTimer);
    persistTimer = setTimeout(() => void ctx.setState({ config: { files, images } }), 1000);
  };
  /** Before anything mentions a new image: forgetting which file it is would upload it a second time. */
  const persistNow = async () => {
    clearTimeout(persistTimer);
    await ctx.setState({ config: { files, images } });
  };

  // ── everything runs one at a time, so two events can't race on the same note ──
  let chain: Promise<void> = Promise.resolve();
  /** The vault's images as the running task found them; the next one looks again. */
  let vaultIndex: string[] | null = null;
  const enqueue = (label: string, task: () => Promise<void>) => {
    const run = () => {
      vaultIndex = null;
      return task();
    };
    chain = chain.then(run).catch((err) => {
      if (err instanceof FileChangedError) {
        ctx.log(`${label}: note changed while syncing; it will sync again`);
        return;
      }
      lastError = err instanceof Error ? err.message : String(err);
      ctx.log(`${label} failed`, err);
      reportActive();
    });
    return chain;
  };

  /** A note and what tells whether it changed since: two writes can carry the same time (Linux). */
  const readNote = async (path: string) => {
    // An editor empties a note and then writes it: one read in between is neither blank nor new.
    for (let tries = 0; ; tries++) {
      const { mtimeMs, size } = await stat(path);
      const raw = await readFile(path, 'utf8');
      if (raw || tries === 3) return { raw, version: { mtimeMs, size } };
      await new Promise((done) => setTimeout(done, 50));
    }
  };

  /** Atomic, and refuses to overwrite a note that changed since we read it (you may be typing in it). */
  const writeGuarded = async (path: string, content: string, read: NoteVersion) => {
    const current = await stat(path).catch(() => null);
    if (!current || current.mtimeMs !== read.mtimeMs || current.size !== read.size) {
      throw new FileChangedError(path);
    }
    const tmp = join(dirname(path), `.${basename(path)}.sync`);
    await writeFile(tmp, content, 'utf8');
    await rename(tmp, path);
  };

  const applyPatch = async (issue: ConnectorIssue, patch: IssuePatch): Promise<ConnectorIssue> => {
    try {
      return await ctx.issues.update(issue.id, patch);
    } catch (err) {
      // A typo in `status:` shouldn't block the rest of the note's edits; the note gets corrected below.
      if (patch.status === undefined) throw err;
      ctx.log(`${issue.identifier}: unknown status "${patch.status}", keeping "${issue.status}"`);
      const { status: _ignored, ...rest } = patch;
      return Object.keys(rest).length > 0 ? ctx.issues.update(issue.id, rest) : issue;
    }
  };

  // ── images: a file in the vault for each one in an issue's text, and the other way ──
  const inVault = (path: string) => {
    const inner = relative(vault, path);
    return !!inner && !inner.startsWith('..') && !isAbsolute(inner);
  };

  /** Looking through the whole vault is only for an embed that names no place, once per task. */
  const vaultImages = async () => (vaultIndex ??= await imagesBelow(vault));

  /**
   * The file an embed in `note` shows: a path from the vault's root or the note, else a name anywhere.
   * Without `note`, what it shows in any other.
   */
  const findImage = async (link: string, note?: string): Promise<string | null> => {
    for (const path of [
      resolve(vault, link),
      ...(note ? [resolve(dirname(note), link)] : []),
      resolve(folder, ATTACHMENTS, link),
    ]) {
      const hidden = relative(vault, path)
        .split('/')
        .some((part) => part.startsWith('.'));
      if (inVault(path) && !hidden && (await isFile(path))) return path;
    }
    const end = `/${link.toLowerCase()}`;
    const named = (await vaultImages()).filter((path) => path.toLowerCase().endsWith(end));
    return named.sort((a, b) => a.length - b.length || a.localeCompare(b))[0] ?? null;
  };

  /**
   * The image an embed shows, uploading its file if `mayUpload` and the app doesn't have it.
   * `inUse`: the images the issue has now, which therefore exist.
   */
  const imageOf = async (link: string, note: string, mayUpload: boolean, inUse: string[]) => {
    const path = await findImage(link, note);
    const known = Object.entries(images);
    const at = path && relative(vault, path);
    let [id, image] = known.find(([, i]) => i.path === at) ?? [];
    if (!id) [id, image] = known.find(([, i]) => i.link === link) ?? [];
    // Its file is gone or can't be used, which doesn't take the image out of the issue.
    if (!path) {
      if (id) return id;
      const paths = [resolve(vault, link), resolve(dirname(note), link)].map((p) =>
        relative(vault, p),
      );
      const end = `/${link.toLowerCase()}`;
      return known.find(
        ([, i]) => paths.includes(i.path) || i.path.toLowerCase().endsWith(end),
      )?.[0];
    }
    if (id && image?.copy && image.path === at && inUse.includes(id)) return id;
    const bytes = await stat(path)
      .then(({ size }) => (size > MAX_IMAGE_BYTES ? null : readFile(path)))
      .catch(() => null);
    if (!bytes) return id;
    const hash = hashOf(bytes);
    if (id && image && (image.copy || image.hash === hash)) {
      // The app deletes images nothing uses, so one that is used again may be gone.
      if (inUse.includes(id) || (await ctx.images.read(id))) {
        if (image.path !== at && image.hash === hash) image.path = at!;
        return id;
      }
    }
    // The very file that was uploaded before is no secret any more.
    if (!mayUpload && image?.hash !== hash) return id;
    const created = await ctx.images.create(bytes);
    if (!created) return id;
    if (id && image) {
      // Replaced, unless it is another file that only has the same name.
      if (image.path === at || !(await isFile(join(vault, image.path)))) delete images[id];
      else image.link = image.path;
    }
    // One that means another file, or none, in the next note is no name for it.
    const own = (await findImage(link)) === path ? link : at!;
    images[created] = { link: own, path: at!, copy: false, hash };
    await persistNow();
    return created;
  };

  /** What an embed of the image says, after writing its file if there is none. */
  const fileOf = async (id: string, identifier: string) => {
    const known = images[id];
    // The user's own file is theirs to delete.
    if (known && (!known.copy || (await isFile(join(vault, known.path))))) return known.link;
    const image = await ctx.images.read(id);
    if (!image) return known?.link;

    const dir = join(folder, ATTACHMENTS);
    const type = image.mime.replace('image/', '').replace('jpeg', 'jpg');
    let path = known && join(vault, known.path);
    if (!path) {
      path = join(dir, `${identifier} ${id.slice(0, 8)}.${type}`);
      const other = await readFile(path).catch(() => null);
      if (other && hashOf(other) !== hashOf(image.bytes)) path = join(dir, `${id}.${type}`);
    }
    await mkdir(dirname(path), { recursive: true });
    const tmp = join(dirname(path), `.${basename(path)}.sync`);
    await writeFile(tmp, image.bytes);
    await rename(tmp, path);
    images[id] = {
      link: known?.link ?? basename(path),
      path: relative(vault, path),
      copy: true,
      hash: hashOf(image.bytes),
    };
    await persistNow();
    return images[id].link;
  };

  /** The images a note embeds. `theirs`: texts from the app, whose embeds aren't the user's to upload. */
  const readImages = async (
    parsed: ParsedNote,
    path: string,
    { theirs = [], missing = [], inUse = [] }: { [k in 'theirs' | 'missing' | 'inUse']?: string[] },
  ) => {
    const text = new Set(theirs.flatMap(mentionedFiles));
    const live = new Set(embeddedFiles(parsed.body));
    const ids = new Map<string, string>();
    const failed: string[] = [];
    for (const link of mentionedFiles(parsed.body)) {
      const mine = !text.has(link) || missing.includes(link);
      const id = live.has(link) && (await imageOf(link, path, mine, inUse));
      if (id) ids.set(link, id);
      else if (mine) failed.push(link);
    }
    return { idOf: (link: string) => ids.get(link), failed };
  };

  const writeImages = async (description: string, identifier: string) => {
    const links = new Map<string, string>();
    for (const id of referencedImages(description)) {
      const link = await fileOf(id, identifier);
      if (link) links.set(id, link);
    }
    return (id: string) => links.get(id);
  };

  // ── the core: reconcile one issue with one note ─────────────────────────────
  const mergeWithFile = async (issue: ConnectorIssue, path: string) => {
    const { raw, version } = await readNote(path);
    const parsed = parseNote(raw);
    if (!parsed.ok) {
      ctx.log(`Leaving ${rel(path)} alone: ${parsed.error}`);
      return;
    }

    const db = snapshotOf(issue);
    const base = files[issue.id]?.base ?? null;
    const { idOf, failed } = await readImages(parsed, path, {
      theirs: [db.description, base?.description ?? ''],
      missing: files[issue.id]?.missing,
      inUse: referencedImages(db.description),
    });
    const found: ImageFiles = { idOf, fileOf: () => undefined };
    const file = noteFields(parsed, basename(path, '.md'), issue.identifier, db.title, found);
    const merged = merge3(base, db, file, issue.updatedAt.getTime(), version.mtimeMs);

    const patch = patchFrom(db, merged);
    if (patch && failed.length > 0) {
      // Before the issue has them too: if this stops half way, they would pass for someone else's.
      files[issue.id] = { path: rel(path), base, missing: failed };
      await persistNow();
    }
    const current = patch ? await applyPatch(issue, patch) : issue;
    const canonical = snapshotOf(current);

    const next = renderNote(raw, parsed, issue.identifier, canonical, {
      idOf,
      fileOf: await writeImages(canonical.description, issue.identifier),
    });
    if (next !== raw) await writeGuarded(path, next, version);

    let finalPath = path;
    const wanted = join(dirname(path), fileNameFor(issue.identifier, canonical.title));
    if (wanted !== path) {
      if (await exists(wanted)) ctx.log(`Not renaming ${rel(path)}: ${rel(wanted)} already exists`);
      else {
        await rename(path, wanted);
        finalPath = wanted;
      }
    }

    files[issue.id] = {
      path: rel(finalPath),
      base: canonical,
      ...(failed.length > 0 && { missing: failed }),
    };
    persist();
  };

  const exportNew = async (issue: ConnectorIssue) => {
    const path = join(folder, fileNameFor(issue.identifier, issue.title));
    if (await exists(path)) return mergeWithFile(issue, path);

    const empty = parseNote('');
    if (!empty.ok) return;
    const snapshot = snapshotOf(issue);
    const note = renderNote('', empty, issue.identifier, snapshot, {
      idOf: () => undefined,
      fileOf: await writeImages(snapshot.description, issue.identifier),
    });
    try {
      await writeFile(path, note, { flag: 'wx' });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'EEXIST') return mergeWithFile(issue, path);
      throw err;
    }
    files[issue.id] = { path: rel(path), base: snapshot };
    persist();
  };

  /** App → vault. `recreateMissing` is false during a rescan, so a note you deleted stays deleted. */
  const syncIssue = async (issue: ConnectorIssue, recreateMissing: boolean) => {
    const entry = files[issue.id];
    if (entry && (await exists(abs(entry.path)))) return mergeWithFile(issue, abs(entry.path));
    if (entry && !recreateMissing) return;
    return exportNew(issue);
  };

  const createFromNote = async (input: NewIssue): Promise<ConnectorIssue> => {
    try {
      return await ctx.issues.create(input);
    } catch (err) {
      if (!input.status) throw err;
      ctx.log(`Unknown status "${input.status}" on a new note; using the default`);
      return ctx.issues.create({ ...input, status: undefined });
    }
  };

  /** Vault → app: a note with no `id` becomes a new issue, and the note is upgraded in place. */
  const importNote = async (path: string) => {
    const { raw } = await readNote(path);
    const parsed = parseNote(raw);
    if (!parsed.ok) {
      ctx.log(`Leaving ${rel(path)} alone: ${parsed.error}`);
      return;
    }
    // Read again since `syncFile`: with an id it isn't new, and its own change event follows.
    if ('id' in parsed.data) return;
    const typed = noteFields(parsed, basename(path, '.md'), null);
    // Obsidian creates "Untitled.md" the instant you press New note; wait for a real title.
    if (!typed.title || (/^Untitled( \d+)?$/.test(typed.title) && !typed.description)) return;
    const { idOf, failed } = await readImages(parsed, path, {});
    const fields = noteFields(parsed, basename(path, '.md'), null, undefined, {
      idOf,
      fileOf: () => undefined,
    });

    const created = await createFromNote({
      title: typed.title,
      description: fields.description || undefined,
      status: fields.status,
      priority: fields.priority,
      dueDate: fields.dueDate || undefined,
      targetDate: fields.targetDate || undefined,
      labels: fields.labels,
    });
    ctx.log(`Imported ${rel(path)} as ${created.identifier}`);
    if (failed.length > 0) files[created.id] = { path: rel(path), base: null, missing: failed };
    await mergeWithFile(created, path);
  };

  /** Vault → app, for one changed note. */
  const syncFile = async (path: string) => {
    if (!(await exists(path))) return;
    // The watcher sees every subfolder, also one that is another workspace's (see `walk`).
    for (let dir = dirname(path); dir !== folder; dir = dirname(dir)) {
      if (((await ownerOf(dir)) ?? ctx.workspace.id) !== ctx.workspace.id) return;
    }
    const { raw } = await readNote(path);
    const parsed = parseNote(raw);
    if (!parsed.ok) {
      ctx.log(`Leaving ${rel(path)} alone: ${parsed.error}`);
      return;
    }
    if (!('id' in parsed.data)) return importNote(path);

    const id = String(parsed.data.id).trim();
    if (!ISSUE_IDENTIFIER.test(id)) return; // not ours
    const issue = await ctx.issues.get(id);
    if (!issue) {
      ctx.log(`${rel(path)} refers to ${id}, which doesn't exist; ignoring it`);
      return;
    }

    // A copy of a synced note (same id) must not fight the original for the issue.
    const entry = files[issue.id];
    if (entry && abs(entry.path) !== path && (await exists(abs(entry.path)))) {
      ctx.log(`Skipping ${rel(path)}: ${id} is already synced from ${entry.path}`);
      return;
    }
    if (!entry || abs(entry.path) !== path)
      files[issue.id] = { ...(entry ?? { base: null }), path: rel(path) };
    await mergeWithFile(issue, path);
  };

  const moveToTrash = async (path: string) => {
    const trash = join(vault, '.trash'); // Obsidian's own trash folder — recoverable from within Obsidian
    await mkdir(trash, { recursive: true });
    let target = join(trash, basename(path));
    if (await exists(target)) target = join(trash, `${Date.now()} ${basename(path)}`);
    await rename(path, target);
  };

  const handleDeleted = async (id: string) => {
    const entry = files[id];
    if (!entry) return;
    delete files[id];
    persist();
    if (await exists(abs(entry.path))) await moveToTrash(abs(entry.path));
  };

  // ── full reconcile (startup, "Sync now", after the DB listener reconnects) ───
  const scan = async () => {
    // Triage issues too, but only so their notes stay tracked (an issue sent back to triage keeps
    // its note and base for when it leaves again); they aren't synced while in triage.
    const all = await ctx.issues.list({ includeTriage: true });
    const known = new Set(all.map((i) => i.id));
    const issues = all.filter((i) => i.statusType !== 'triage');

    const noteFor = new Map<string, string>();
    const toImport: string[] = [];
    for (const path of await walk(folder, ctx.workspace.id)) {
      const parsed = parseNote(await readFile(path, 'utf8'));
      if (!parsed.ok) {
        ctx.log(`Leaving ${rel(path)} alone: ${parsed.error}`);
        continue;
      }
      if (!('id' in parsed.data)) {
        toImport.push(path);
        continue;
      }
      const id = String(parsed.data.id).trim();
      if (!ISSUE_IDENTIFIER.test(id)) continue;
      if (noteFor.has(id)) ctx.log(`Skipping ${rel(path)}: duplicate of ${rel(noteFor.get(id)!)}`);
      else noteFor.set(id, path);
    }

    for (const issue of all) {
      if (issue.statusType !== 'triage') continue;
      const path = noteFor.get(issue.identifier);
      const entry = files[issue.id];
      if (path && entry && abs(entry.path) !== path)
        files[issue.id] = { ...entry, path: rel(path) };
    }
    for (const issue of issues) {
      const path = noteFor.get(issue.identifier);
      if (path) {
        const entry = files[issue.id];
        if (!entry || abs(entry.path) !== path)
          files[issue.id] = { ...(entry ?? { base: null }), path: rel(path) };
        await mergeWithFile(issue, path);
      } else {
        await syncIssue(issue, false);
      }
    }
    for (const path of toImport) await importNote(path);

    // Issues deleted while we weren't running: stop tracking them (their notes are left in place).
    for (const id of Object.keys(files)) if (!known.has(id)) delete files[id];

    persist();
    lastError = null;
    reportActive();
  };

  // ── wiring ──────────────────────────────────────────────────────────────────
  const offChange = ctx.issues.onChange((change) => {
    void enqueue(`issue ${change.id}`, async () => {
      if (change.type === 'deleted') return handleDeleted(change.id);
      const issue = await ctx.issues.get(change.id);
      // Triage is outside the workflow: no note until the issue leaves it (like the full scan,
      // whose issue list leaves triage out).
      if (issue && issue.statusType !== 'triage') await syncIssue(issue, true);
    });
  });

  const watcher = watch(folder, {
    ignoreInitial: true,
    ignored: (path, stats) =>
      basename(path).startsWith('.') || (!!stats?.isFile() && !path.endsWith('.md')),
    // Obsidian autosaves every couple of seconds while you type; wait for the write to settle.
    awaitWriteFinish: { stabilityThreshold: 400, pollInterval: 100 },
  });
  // Deleting a note is deliberately not handled: it must never delete the issue.
  watcher.on('add', (path) => void enqueue(`note ${rel(path)}`, () => syncFile(path)));
  watcher.on('change', (path) => void enqueue(`note ${rel(path)}`, () => syncFile(path)));
  watcher.on('error', (err) => ctx.log('watcher error', err));
  await new Promise<void>((resolveReady) => watcher.once('ready', () => resolveReady()));

  await enqueue('initial scan', scan);
  ctx.log(`Syncing with ${folder}`);

  return {
    rescan: () => enqueue('rescan', scan),
    async stop() {
      offChange();
      await watcher.close();
      await chain;
      clearTimeout(persistTimer);
      await ctx.setState({ config: { files, images } });
    },
  };
}

export function createObsidianConnector(): Connector {
  let running: Running | null = null;

  return {
    id: 'obsidian',
    name: 'Obsidian',
    description: 'Two-way sync between issues and Markdown notes in a folder of your vault.',
    workspaceSetting: 'OBSIDIAN_WORKSPACE',

    async start(ctx) {
      running = await startObsidian(ctx);
      if (!running) return;
      return () => running?.stop();
    },

    async pull() {
      await running?.rescan();
    },
  };
}
