import { eq } from 'drizzle-orm';
import { db, schema } from '../db';
import { credit, type Actor } from './actor';
import { BadRequestError, NotFoundError } from './errors';
import { personIn } from './users';

const { issueImages } = schema;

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
