import { fuzzyResolution, isFuzzyToken } from '@task-app/shared/fuzzy-date';
import { Document, parseDocument } from 'yaml';
import type { ConnectorIssue } from '../../types';
import { toIssueImages, toNoteImages } from './images';

/** The synced fields of an issue. The unit the merge compares. */
export type Snapshot = {
  title: string;
  description: string;
  status: string;
  priority: number;
  /** YYYY-MM-DD, or '' for none. */
  dueDate: string;
  /** A month/quarter/half/year token (`2026-Q4`), or '' for none. */
  targetDate: string;
  /** Sorted, de-duplicated. */
  labels: string[];
};

/** What a note actually specifies. A missing field means "no opinion" (the app's value stands). */
export type NoteFields = Partial<Snapshot>;

/** Which file in the vault is which image of the app, both ways. */
export type ImageFiles = {
  idOf(file: string): string | undefined;
  fileOf(id: string): string | undefined;
};
const NO_IMAGES: ImageFiles = { idOf: () => undefined, fileOf: () => undefined };

export const PRIORITY_NAMES = ['none', 'urgent', 'high', 'medium', 'low'] as const;

export type ParsedNote = {
  /** Null when the file has no frontmatter block. */
  doc: Document | null;
  data: Record<string, unknown>;
  body: string;
};
export type ParseResult = ({ ok: true } & ParsedNote) | { ok: false; error: string };

const FRONTMATTER = /^---\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?:\r?\n|$)/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Body text as compared and stored: LF endings, no leading blank lines, no trailing whitespace. */
export function normalizeBody(body: string): string {
  return body.replace(/\r\n/g, '\n').replace(/^\n+/, '').trimEnd();
}

export function snapshotOf(issue: ConnectorIssue): Snapshot {
  return {
    title: issue.title,
    description: normalizeBody(issue.description),
    status: issue.status,
    priority: issue.priority,
    dueDate: issue.dueDate ?? '',
    targetDate: issue.targetDate ?? '',
    labels: [...new Set(issue.labels)].sort(),
  };
}

/**
 * Never throws and never guesses: a note whose frontmatter is broken comes back as `ok: false`
 * so the caller can leave the file untouched instead of "repairing" (and destroying) it.
 */
export function parseNote(raw: string): ParseResult {
  const text = raw.startsWith('\uFEFF') ? raw.slice(1) : raw;
  const match = FRONTMATTER.exec(text);
  if (!match) return { ok: true, doc: null, data: {}, body: text };

  const doc = parseDocument(match[1] ?? '');
  if (doc.errors.length > 0) {
    return { ok: false, error: `invalid frontmatter (${doc.errors[0]!.message.split('\n')[0]})` };
  }
  const data = doc.toJS() ?? {};
  if (typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, error: 'frontmatter is not a set of properties' };
  }
  return {
    ok: true,
    doc,
    data: data as Record<string, unknown>,
    body: text.slice(match[0].length),
  };
}

/** Characters Obsidian and the filesystem dislike in a filename (also break `[[links]]`). */
export function cleanFileName(title: string): string {
  return title
    .replace(/[\\/:*?"<>|#^[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\.+$/, '')
    .slice(0, 100)
    .trim();
}

export function fileNameFor(identifier: string, title: string): string {
  const clean = cleanFileName(title);
  return clean ? `${identifier} ${clean}.md` : `${identifier}.md`;
}

/**
 * The note's title is its filename. `knownTitle` (the app's title) wins when it would produce
 * this exact filename — otherwise a title containing "/" or ":" would look like a rename forever.
 */
export function titleFromStem(
  stem: string,
  identifier: string | string[] | null,
  knownTitle?: string,
): string {
  let title = stem.trim();
  // Several when the issue moved to another team: the note still has the old identifier (its file
  // name and `id`) until the next sync renames it, and that prefix is not part of the title.
  for (const id of [identifier ?? []].flat()) {
    if (title.startsWith(`${id} `)) {
      title = title.slice(id.length + 1).trim();
      break;
    }
    if (title === id) {
      title = '';
      break;
    }
  }
  if (knownTitle !== undefined && cleanFileName(knownTitle) === title) return knownTitle;
  return title;
}

function parsePriority(v: unknown): number | undefined {
  if (v === null) return 0;
  if (typeof v === 'number') return Number.isInteger(v) && v >= 0 && v <= 4 ? v : undefined;
  if (typeof v !== 'string') return undefined;
  const word = v.trim().toLowerCase();
  const byName = (PRIORITY_NAMES as readonly string[]).indexOf(word);
  if (byName >= 0) return byName;
  return /^[0-4]$/.test(word) ? Number(word) : undefined;
}

function parseDue(v: unknown): string | undefined {
  if (v === null || v === '') return '';
  if (v instanceof Date)
    return Number.isNaN(v.getTime()) ? undefined : v.toISOString().slice(0, 10);
  return typeof v === 'string' && DATE.test(v.trim()) ? v.trim() : undefined;
}

/**
 * A `target` property: '' for none, the token for a valid issue target, undefined for anything else
 * (a day, a typo). YAML reads `target: 2026` as a number, hence the String().
 */
function parseTarget(v: unknown): string | undefined {
  if (v === null || v === '') return '';
  if (typeof v !== 'string' && typeof v !== 'number') return undefined;
  const token = String(v).trim();
  return isFuzzyToken(token) && fuzzyResolution(token) !== 'day' ? token : undefined;
}

function parseLabels(v: unknown): string[] | undefined {
  if (v === null) return [];
  const items = Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : undefined;
  if (!items) return undefined;
  const labels = items.map((item) => String(item).trim().replace(/^#/, '')).filter(Boolean);
  return [...new Set(labels)].sort();
}

export function noteFields(
  note: ParsedNote,
  fileStem: string,
  identifier: string | null,
  knownTitle?: string,
  images = NO_IMAGES,
): NoteFields {
  const fields: NoteFields = {
    description: toIssueImages(normalizeBody(note.body), images.idOf),
  };

  const noteId = typeof note.data.id === 'string' ? note.data.id.trim() : '';
  const ids = identifier && noteId && noteId !== identifier ? [identifier, noteId] : identifier;
  const title = titleFromStem(fileStem, ids, knownTitle);
  if (title) fields.title = title;

  const { status, priority, due, target, labels } = note.data;
  if (typeof status === 'string' && status.trim()) fields.status = status.trim();
  if ('priority' in note.data) fields.priority = parsePriority(priority);
  if ('due' in note.data) fields.dueDate = parseDue(due);
  if ('target' in note.data) fields.targetDate = parseTarget(target);
  if ('labels' in note.data) fields.labels = parseLabels(labels);
  return fields;
}

const sameList = (a: string[], b: string[]) =>
  a.length === b.length && a.every((x, i) => x === b[i]);

function aliasesOf(note: ParsedNote): string[] {
  const { aliases } = note.data;
  if (Array.isArray(aliases)) return aliases.map(String);
  return typeof aliases === 'string' ? [aliases] : [];
}

/**
 * The note that should exist for `snapshot`. Returns `raw` byte-for-byte when the note already
 * says the right thing — so an in-sync vault is never rewritten, which is what stops the
 * file-watcher and the database listener from feeding each other.
 * Properties the user added (tags, cssclasses, ...) and YAML comments are preserved.
 */
export function renderNote(
  raw: string,
  note: ParsedNote,
  identifier: string,
  snapshot: Snapshot,
  images = NO_IMAGES,
): string {
  const f = noteFields(note, '', null, undefined, images);
  // A `target` the app can't read (a day, a typo) is left as the user wrote it — never "repaired"
  // into the app's value — until they fix it.
  const targetOk =
    ('target' in note.data && f.targetDate === undefined) ||
    (f.targetDate ?? '') === snapshot.targetDate;
  const frontmatterOk =
    String(note.data.id) === identifier &&
    aliasesOf(note).includes(identifier) &&
    f.status?.toLowerCase() === snapshot.status.toLowerCase() &&
    f.priority === snapshot.priority &&
    (f.dueDate ?? '') === snapshot.dueDate &&
    targetOk &&
    sameList(f.labels ?? [], snapshot.labels);
  // Compared as the app has it: how the note embeds an image (a path, a name) is the user's choice.
  const bodyOk = f.description === snapshot.description;
  // Changes nothing but a reference that isn't an embed yet.
  const sameBody = toNoteImages(note.body, images.fileOf);
  if (frontmatterOk && bodyOk && sameBody === note.body) return raw;

  const doc = note.doc ?? new Document({});
  if (!frontmatterOk) {
    doc.set('id', identifier);
    const aliases = aliasesOf(note);
    if (!aliases.includes(identifier)) doc.set('aliases', [identifier, ...aliases]);
    if (f.status?.toLowerCase() !== snapshot.status.toLowerCase())
      doc.set('status', snapshot.status);
    if (f.priority !== snapshot.priority)
      doc.set('priority', PRIORITY_NAMES[snapshot.priority] ?? 'none');
    if ((f.dueDate ?? '') !== snapshot.dueDate) {
      if (snapshot.dueDate) doc.set('due', snapshot.dueDate);
      else doc.delete('due');
    }
    if (!targetOk) {
      // A year as a plain number, so it reads `target: 2026` rather than a quoted string.
      if (snapshot.targetDate) {
        doc.set(
          'target',
          /^\d{4}$/.test(snapshot.targetDate) ? Number(snapshot.targetDate) : snapshot.targetDate,
        );
      } else doc.delete('target');
    }
    if (!sameList(f.labels ?? [], snapshot.labels)) {
      if (snapshot.labels.length > 0) doc.set('labels', snapshot.labels);
      else doc.delete('labels');
    }
  }

  const yaml = doc.toString({ lineWidth: 0 }).trimEnd();
  const description = toNoteImages(snapshot.description, images.fileOf);
  const body = bodyOk ? sameBody : description ? `\n${description}\n` : '';
  return `---\n${yaml}\n---\n${body}`;
}
