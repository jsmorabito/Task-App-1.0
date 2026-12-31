// Images in an issue's text: `![alt](/files/<id>)`, the server's `/files` route. Only that address is
// ever drawn as an image. Any other stays text, so pasted Markdown can't make the page load something
// from another server (which would tell it who is reading, and when).

const PATH = String.raw`\/files\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}`;
const ONLY_PATH = new RegExp(`^${PATH}$`, 'i');
const REFERENCE = new RegExp(String.raw`!\[((?:[^[\]\\]|\\.)*)\]\((${PATH})\)`, 'gi');

export const isImagePath = (url: string) => ONLY_PATH.test(url);

export const unescapeAlt = (alt: string) => alt.replace(/\\(.)/g, '$1');

/** The reference for an uploaded file, described by its name. */
export function imageMarkdown(id: string, fileName: string) {
  const alt = fileName
    .replace(/\.[a-z0-9]{1,5}$/i, '')
    .replace(/[[\]\\`*_<>\s]+/g, ' ')
    .trim();
  return `![${alt || 'image'}](/files/${id})`;
}

export type TextPart = { text: string } | { src: string; alt: string };

/** Text cut at its images, for showing it outside the editor. An image has its own line, so the line
 * breaks around it are dropped. */
export function splitImages(body: string): TextPart[] {
  const parts: TextPart[] = [];
  let at = 0;
  const addText = (to: number, beforeImage: boolean) => {
    let text = body.slice(at, to);
    if (at > 0) text = text.replace(/^[ \t]*\n/, '');
    if (beforeImage) text = text.replace(/\n[ \t]*$/, '');
    if (text.trim()) parts.push({ text });
  };
  for (const match of body.matchAll(REFERENCE)) {
    addText(match.index, true);
    parts.push({ src: match[2]!, alt: unescapeAlt(match[1]!) });
    at = match.index + match[0].length;
  }
  addText(body.length, false);
  return parts;
}

/** Text for a one-line preview: an image is named instead of showing its address. */
export const nameImages = (body: string) => body.replace(REFERENCE, '(image)');

/** The longer side of a photo. */
const LONG_SIDE = 2000;
/** A long, narrow image (a screenshot of a whole page) keeps this much of its shorter side, or its text
 * couldn't be read. */
const SHORT_SIDE = 1200;
/** What a canvas (iOS: 16.7 million pixels) and WebP (16383 a side) can hold. */
const MAX_PIXELS = 16_000_000;
const MAX_SIDE = 16_000;

/** The size an image is shrunk to before it is sent; never enlarged. */
export function uploadSize(width: number, height: number) {
  const long = Math.max(width, height);
  const short = Math.min(width, height);
  const scale = Math.min(
    1,
    Math.max(LONG_SIDE / long, SHORT_SIDE / short),
    MAX_SIDE / long,
    Math.sqrt(MAX_PIXELS / (width * height)),
  );
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** Whether a PNG or WebP file moves. A canvas would keep only its first frame. */
export function isAnimated(bytes: Uint8Array): boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ascii = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));
  if (ascii(0) === 'RIFF' && ascii(8) === 'WEBP') {
    return ascii(12) === 'VP8X' && ((bytes[20] ?? 0) & 0x02) !== 0;
  }
  if (ascii(0) !== '\x89PNG') return false;
  // An animated PNG says so (`acTL`) before its pixels (`IDAT`). A chunk: length, name, data, checksum.
  for (let at = 8; at + 8 <= bytes.length; at += 12 + view.getUint32(at)) {
    if (ascii(at + 4) === 'acTL') return true;
    if (ascii(at + 4) === 'IDAT') return false;
  }
  return false;
}
