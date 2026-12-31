import { and, eq, inArray, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import { db, schema } from '../db';
import { credit, type Actor } from './actor';
import { BadRequestError, NotFoundError } from './errors';
import { imageSize, stripJpeg } from './image-file';
import { resolveIssueRef, updateIssueTx } from './issues';
import { fetchPublicFile, normalizeUrl } from './link-preview';
import type { AddImageInput } from './schemas';
import { inWorkspace } from './scoped';
import type { Scope } from './scope';
import { personIn } from './users';

const { issueImages } = schema;

/**
 * Every text whose images the web app shows: descriptions, comments and updates, in the trash too. An
 * image that none of them refers to is deleted, so **a new Markdown column must be added here**
 * (images.test.ts fails for one that is neither here nor named there as plain text).
 */
export const IMAGE_TEXTS = [
  schema.issues.description,
  schema.comments.body,
  schema.recurringIssues.description,
  schema.projects.description,
  schema.projectComments.body,
  schema.projectUpdates.body,
  schema.projectMilestones.description,
  schema.initiatives.description,
];

/** How long an image stays after the last text let go of it: long enough to cut it from one issue and
 * paste it into another, or to finish a draft. */
export const UNUSED_IMAGE_MS = 24 * 60 * 60_000;

/** The web shrinks photos before sending them, so this is far above what it uploads. */
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

/**
 * An image's type from its first bytes, or null for anything else. What the sender calls it is never
 * used: it is served back under this type, and an HTML page or an SVG (which can hold scripts) must not be.
 */
export function sniffImage(bytes: Buffer): string | null {
  const ascii = (from: number, to: number) => bytes.toString('latin1', from, to);
  if (ascii(0, 8) === '\x89PNG\r\n\x1a\n') return 'image/png';
  if (ascii(0, 3) === '\xff\xd8\xff') return 'image/jpeg';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  if (/^GIF8[79]a$/.test(ascii(0, 6))) return 'image/gif';
  return null;
}

/** Stores an image in the actor's workspace. Text shows it with `![alt](/files/<id>)`. */
export async function createImage(bytes: Buffer, actor: Actor) {
  if (bytes.length > MAX_IMAGE_BYTES) throw new BadRequestError('Images can be up to 10 MB');
  const mime = sniffImage(bytes);
  if (!mime) throw new BadRequestError('Only PNG, JPEG, WebP and GIF images can be added');
  const [image] = await db
    .insert(issueImages)
    .values({ workspaceId: actor.workspaceId, mime, bytes, ...credit(actor) })
    .returning({ id: issueImages.id });
  return image!;
}

/**
 * An image, for an account with access to its workspace. The one lookup by a client's id without a
 * scope: an `<img>` can't say which workspace it means, so the image's own decides. One of a workspace
 * they aren't in gets the same error as one that doesn't exist.
 */
export async function openImage(id: string, accountId: string) {
  const [image] = await db
    .select({ workspaceId: issueImages.workspaceId })
    .from(issueImages)
    .where(eq(issueImages.id, id));
  if (!image || !(await personIn(accountId, image))) throw new NotFoundError('Image not found');
  const [file] = await db
    .select({ mime: issueImages.mime, bytes: issueImages.bytes })
    .from(issueImages)
    .where(eq(issueImages.id, id));
  if (!file) throw new NotFoundError('Image not found');
  return file;
}

/** The images a text shows, in order, each once. */
export const imageIds = (text: string) => [
  ...new Set(
    [
      ...text.matchAll(/!\[[^\]]*\]\(\/files\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\)/gi),
    ].map((m) => m[1]!.toLowerCase()),
  ),
];

/** The largest image shown to a model. Claude's apps refuse a tool result over about 1 MB, and an image
 * in one is base64, a third longer. */
export const MAX_VIEW_BYTES = 730_000;
/** Claude refuses a whole request over one image with a longer side than this. */
const MAX_VIEW_SIDE = 8000;
/** And it is stricter with every image once a conversation holds more than 20. */
const MAX_VIEWS = 5;

/**
 * Images for a model to look at: those of `ids` in this workspace, in order, at most `MAX_VIEWS` and
 * `room` bytes together. `left` didn't fit but can be shown alone; `never` can't be shown at all (too
 * large, or damaged). An id of another workspace is as absent as one that doesn't exist, whoever is
 * asking: a connection is for one workspace.
 */
export async function viewImages(ids: string[], room: number, scope: Scope) {
  const shown: { id: string; mime: string; bytes: Buffer }[] = [];
  const left: string[] = [];
  const never: string[] = [];
  if (!ids.length) return { shown, left, never };
  const rows = await db
    .select({ id: issueImages.id, size: sql<number>`length(${issueImages.bytes})` })
    .from(issueImages)
    .where(and(inArray(issueImages.id, ids), inWorkspace(issueImages, scope)));
  const sizes = new Map(rows.map((i) => [i.id, i.size]));
  for (const id of ids) {
    const size = sizes.get(id);
    if (size === undefined) continue;
    if (size > MAX_VIEW_BYTES) never.push(id);
    else if (size > room || shown.length === MAX_VIEWS) left.push(id);
    else {
      const [file] = await db
        .select({ id: issueImages.id, mime: issueImages.mime, bytes: issueImages.bytes })
        .from(issueImages)
        .where(and(eq(issueImages.id, id), inWorkspace(issueImages, scope)));
      if (!file) continue;
      const pixels = imageSize(file.bytes, file.mime);
      if (pixels && Math.max(pixels.width, pixels.height) <= MAX_VIEW_SIDE) {
        shown.push(file);
        room -= size;
      } else never.push(id);
    }
  }
  return { shown, left, never };
}

/** An image's type and size, by its id or its address in a text (`/files/<id>`). */
export async function imageInfo(ref: string, scope: Scope) {
  const id = /^(?:\/files\/)?([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i.exec(ref.trim())?.[1];
  const [image] = id
    ? await db
        .select({
          id: issueImages.id,
          mime: issueImages.mime,
          size: sql<number>`length(${issueImages.bytes})`,
        })
        .from(issueImages)
        .where(and(eq(issueImages.id, id), inWorkspace(issueImages, scope)))
    : [];
  if (!image) throw new NotFoundError('Image not found');
  return image;
}

/** The reference that shows an image. A description that would end it early is cleaned, not escaped. */
const imageMarkdown = (id: string, alt = '') =>
  `![${alt.replace(/[[\]\\`*_<>\s]+/g, ' ').trim() || 'image'}](/files/${id})`;

/**
 * `createImage` for a file the web hasn't been through: one that is cut off is refused (a model's
 * base64 often is), and a photo loses what the web drops by re-encoding it, such as where it was taken.
 */
export async function createWholeImage(bytes: Buffer, actor: Actor) {
  const mime = sniffImage(bytes);
  if (mime && !imageSize(bytes, mime)) {
    throw new BadRequestError(
      'That image is cut off or damaged. Send the whole file, or its `url` if it has a public one.',
    );
  }
  return createImage(mime === 'image/jpeg' ? stripJpeg(bytes) : bytes, actor);
}

/** An image of this workspace, or null. */
export async function readImage(id: string, scope: Scope) {
  const [image] = await db
    .select({ mime: issueImages.mime, bytes: issueImages.bytes })
    .from(issueImages)
    .where(and(eq(issueImages.id, id), inWorkspace(issueImages, scope)));
  return image ?? null;
}

/**
 * Stores an image from base64 or a public address and returns the Markdown that shows it. With `ref`
 * it also goes at the end of that issue's description.
 */
export async function addImage(input: AddImageInput, actor: Actor) {
  const { ref, data, url, alt } = input;
  if ((data === undefined) === (url === undefined)) {
    throw new BadRequestError('Give either `data` or `url`');
  }
  // Before anything is fetched or stored.
  const issueId = ref === undefined ? null : await resolveIssueRef(ref, actor);
  let bytes: Buffer;
  if (data !== undefined) {
    bytes = Buffer.from(data.replace(/^data:[^,]*,/, ''), 'base64');
  } else {
    const address = normalizeUrl(url!);
    if (!address) throw new BadRequestError('That is not a web address');
    bytes = await fetchPublicFile(address, MAX_IMAGE_BYTES, 'image/*');
  }
  const { id } = await createWholeImage(bytes, actor);
  const markdown = imageMarkdown(id, alt);
  if (issueId) {
    await db.transaction(async (tx) => {
      // Locked, so a description being saved at the same moment isn't written over.
      const [issue] = await tx
        .select({ description: schema.issues.description })
        .from(schema.issues)
        .where(eq(schema.issues.id, issueId))
        .for('update');
      const before = issue?.description?.trimEnd();
      const description = before ? `${before}\n\n${markdown}` : markdown;
      await updateIssueTx(tx, issueId, { description }, actor);
    });
  }
  return { id, markdown, addedTo: ref ?? null };
}

/**
 * Deletes the images of all workspaces that no text has referred to for `UNUSED_IMAGE_MS`. The time
 * counts from the first cleanup that found one unused, not from its upload: an old image being moved
 * is unused for a moment too. A use found in any workspace keeps it.
 */
export async function deleteUnusedImagesEverywhere(now = new Date()) {
  const ids = IMAGE_TEXTS.map(
    (text) => sql`
      select (regexp_matches(lower(${text}), '/files/([0-9a-f-]{36})', 'g'))[1]
      from ${text.table} where ${text} ilike '%/files/%'`,
  );
  const used = sql`${issueImages.id}::text in (${sql.join(ids, sql` union all `)})`;
  return db.transaction(async (tx) => {
    await tx
      .update(issueImages)
      .set({ unusedSince: null })
      .where(and(isNotNull(issueImages.unusedSince), used));
    const deleted = await tx
      .delete(issueImages)
      .where(
        and(
          lt(issueImages.unusedSince, new Date(now.getTime() - UNUSED_IMAGE_MS)),
          sql`not ${used}`,
        ),
      )
      .returning({ id: issueImages.id });
    await tx
      .update(issueImages)
      .set({ unusedSince: now })
      .where(and(isNull(issueImages.unusedSince), sql`not ${used}`));
    return deleted.length;
  });
}
