export type Fit = 'cover' | 'contain';

const SIZE = 64;

/**
 * Resizes a picked picture to a 64px square PNG data URL, small enough to store inline. `cover` crops
 * it to the square, `contain` keeps all of it. Read through an `<img>`: `createImageBitmap` refuses SVG.
 * Throws when the browser can't read the file or draws nothing from it.
 */
export async function toAvatar(file: File, fit: Fit): Promise<string> {
  const isSvg = file.type === 'image/svg+xml' || /\.svg$/i.test(file.name);
  const url = URL.createObjectURL(isSvg ? sizedSvg(await file.text()) : file);
  try {
    const picture = new Image();
    picture.src = url;
    await picture.decode();
    return draw(picture, fit);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** The SVG with a width and height in pixels: without them some browsers draw nothing on a canvas. */
function sizedSvg(text: string): Blob {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  const svg = doc.documentElement;
  const [width, height] = svgSize(
    svg.getAttribute('width'),
    svg.getAttribute('height'),
    svg.getAttribute('viewBox'),
  );
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
  return new Blob([new XMLSerializer().serializeToString(doc)], { type: 'image/svg+xml' });
}

/** Pixels of an absolute SVG length; null for a missing, relative (`100%`, `1em`) or useless one. */
function pixels(length: string | null): number | null {
  const [, number, unit] =
    /^\s*\+?(\d*\.?\d+)\s*(px|pt|pc|mm|cm|in)?\s*$/i.exec(length ?? '') ?? [];
  const perUnit = { px: 1, pt: 4 / 3, pc: 16, mm: 96 / 25.4, cm: 96 / 2.54, in: 96 };
  const value = Number(number) * perUnit[(unit?.toLowerCase() ?? 'px') as keyof typeof perUnit];
  return value > 0 ? value : null;
}

/** The size to draw an SVG at: its own, completed with the shape of its viewBox, else a square. */
export function svgSize(
  width: string | null,
  height: string | null,
  viewBox: string | null,
): [number, number] {
  const box = (viewBox ?? '')
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  const ratio = box.length === 4 && box[2]! > 0 && box[3]! > 0 ? box[2]! / box[3]! : 1;
  const w = pixels(width);
  const h = pixels(height);
  if (w && h) return [w, h];
  if (w) return [w, w / ratio];
  if (h) return [h * ratio, h];
  return ratio >= 1 ? [512, 512 / ratio] : [512 * ratio, 512];
}

/** Whether RGBA pixels are all fully transparent. */
export function isBlank(rgba: ArrayLike<number>): boolean {
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i]) return false;
  return true;
}

function draw(picture: HTMLImageElement, fit: Fit): string {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  const { naturalWidth: w, naturalHeight: h } = picture;
  if (!w || !h) throw new Error('The picture has no size');
  const scale = SIZE / (fit === 'cover' ? Math.min(w, h) : Math.max(w, h));
  ctx.drawImage(picture, (SIZE - w * scale) / 2, (SIZE - h * scale) / 2, w * scale, h * scale);
  if (isBlank(ctx.getImageData(0, 0, SIZE, SIZE).data)) throw new Error('The picture is blank');
  return canvas.toDataURL('image/png');
}
