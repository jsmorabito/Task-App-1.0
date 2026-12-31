import { imageMarkdown, isAnimated, uploadSize } from './markdown/images';
import { workspaceHeaders } from './workspace';

/** A PNG or WebP this small that needs no shrinking goes as it is. */
const SMALL_BYTES = 1024 * 1024;
/** Above this a screenshot is sent as JPEG where the browser can't make WebP (Safari). */
const PNG_LIMIT = 3 * 1024 * 1024;

const encode = (canvas: HTMLCanvasElement, type: string) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.9));

/**
 * What is sent for a picked file: photos and big screenshots shrunk and re-encoded, which is also what
 * drops the place and time a camera writes into a JPEG.
 */
async function prepare(file: File): Promise<Blob> {
  // Re-encoding would keep only the first frame.
  if (file.type === 'image/gif') return file;
  if (file.type === 'image/svg+xml') throw new Error('SVG images can’t be added. Try a PNG.');
  const keep = file.type === 'image/png' || file.type === 'image/webp';
  if (keep && isAnimated(new Uint8Array(await file.arrayBuffer()))) return file;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error(`${file.name} can’t be read as an image. Try a PNG or JPEG.`);
  }
  const canvas = document.createElement('canvas');
  try {
    const size = uploadSize(bitmap.width, bitmap.height);
    if (keep && size.width === bitmap.width && size.height === bitmap.height) {
      if (file.size <= SMALL_BYTES) return file;
    }
    Object.assign(canvas, size);
    const context = canvas.getContext('2d')!;
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, size.width, size.height);
    // A browser that can't make a type silently makes a PNG.
    const best = await encode(canvas, 'image/webp');
    if (best?.type === 'image/webp') return best;
    if (best && file.type !== 'image/jpeg' && best.size <= PNG_LIMIT) return best;
    // JPEG has no transparency; without this it would come out black.
    context.globalCompositeOperation = 'destination-over';
    context.fillStyle = 'white';
    context.fillRect(0, 0, size.width, size.height);
    const jpeg = await encode(canvas, 'image/jpeg');
    if (!jpeg) throw new Error(`${file.name} is too large to prepare.`);
    return jpeg;
  } finally {
    bitmap.close();
    // Safari holds a canvas's memory until it is collected, unless it is emptied.
    canvas.width = canvas.height = 0;
  }
}

let preparing: Promise<unknown> = Promise.resolve();

/** One at a time, however many are added: a phone's photo takes ~50 MB while it is open, and ten at
 * once can make the browser drop the page. */
function prepareNext(file: File): Promise<Blob> {
  const next = preparing.then(() => prepare(file));
  preparing = next.catch(() => {});
  return next;
}

/** Uploads an image to this workspace; resolves to the Markdown that shows it. */
export async function uploadImage(file: File): Promise<string> {
  const body = await prepareNext(file);
  const res = await fetch('/files', {
    method: 'POST',
    headers: { 'content-type': body.type, ...workspaceHeaders() },
    body,
  });
  const answer = (await res.json().catch(() => null)) as { id?: string; error?: string } | null;
  if (!res.ok || !answer?.id) throw new Error(answer?.error ?? 'The server didn’t take the image.');
  return imageMarkdown(answer.id, file.name);
}
