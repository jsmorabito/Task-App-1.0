/**
 * What an image file says about itself, read without decoding its pixels: whether it is whole, how
 * large it is, and a JPEG without its metadata. Pure, so it is unit-tested.
 */
import { crc32 } from 'node:zlib';

export type ImageSize = { width: number; height: number };

/** The size of a whole image of type `mime` (`sniffImage`), or null when it is cut off or damaged. */
export function imageSize(bytes: Buffer, mime: string): ImageSize | null {
  const read = { 'image/png': png, 'image/jpeg': jpegSize, 'image/gif': gif, 'image/webp': webp }[
    mime
  ];
  try {
    const size = read?.(bytes);
    return size && size.width > 0 && size.height > 0 ? size : null;
  } catch (error) {
    // A length that points past the end of the file.
    if (error instanceof RangeError) return null;
    throw error;
  }
}

/** Chunks of length, name, data and checksum, from IHDR (the size) to IEND. */
function png(bytes: Buffer): ImageSize | null {
  let size: ImageSize | null = null;
  let pixels = false;
  for (let at = 8; ;) {
    const end = at + 8 + bytes.readUInt32BE(at);
    const name = bytes.toString('latin1', at + 4, at + 8);
    if (bytes.readUInt32BE(end) !== crc32(bytes.subarray(at + 4, end))) return null;
    if (name === 'IHDR') {
      size = { width: bytes.readUInt32BE(at + 8), height: bytes.readUInt32BE(at + 12) };
    }
    if (name === 'IDAT') pixels = true;
    if (name === 'IEND') return pixels ? size : null;
    at = end + 4;
  }
}

/** Blocks until the trailer. Some encoders leave the trailer out, so ending between blocks is fine. */
function gif(bytes: Buffer): ImageSize | null {
  const size = { width: bytes.readUInt16LE(6), height: bytes.readUInt16LE(8) };
  const colors = (flags: number) => (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0);
  const skipData = (from: number) => {
    let at = from;
    while (bytes.readUInt8(at) !== 0) at += 1 + bytes.readUInt8(at);
    return at + 1;
  };
  let at = 13 + colors(bytes.readUInt8(10));
  let frames = 0;
  while (at < bytes.length) {
    const kind = bytes.readUInt8(at);
    if (kind === 0x3b) break;
    if (kind === 0x21) at = skipData(at + 2);
    else if (kind === 0x2c) {
      at = skipData(at + 11 + colors(bytes.readUInt8(at + 9)));
      frames++;
    } else return null;
  }
  return frames ? size : null;
}

/** RIFF: chunks of name, length and data (padded to an even length), as long as the header says. */
function webp(bytes: Buffer): ImageSize | null {
  const end = 8 + bytes.readUInt32LE(4);
  if (end > bytes.length) return null;
  let canvas: ImageSize | null = null;
  let frame: ImageSize | null = null;
  let animated = false;
  for (let at = 12; at + 8 <= end;) {
    const name = bytes.toString('latin1', at, at + 4);
    const length = bytes.readUInt32LE(at + 4);
    const data = at + 8;
    if (data + length > end) return null;
    if (name === 'VP8X') {
      canvas = {
        width: bytes.readUIntLE(data + 4, 3) + 1,
        height: bytes.readUIntLE(data + 7, 3) + 1,
      };
    } else if (name === 'VP8 ') {
      frame = {
        width: bytes.readUInt16LE(data + 6) & 0x3fff,
        height: bytes.readUInt16LE(data + 8) & 0x3fff,
      };
    } else if (name === 'VP8L') {
      const bits = bytes.readUInt32LE(data + 1);
      frame = { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    } else if (name === 'ANMF') animated = true;
    at = data + length + (length % 2);
  }
  return frame || animated ? (canvas ?? frame) : null;
}

type Segment = { marker: number; start: number; end: number };

/**
 * A JPEG's segments up to and including the end marker, each with its marker bytes; a scan includes the
 * pixels after it. Null when the end never comes. What follows the end (phones put a second photo
 * there, with metadata of its own) is not included.
 */
function jpegSegments(bytes: Buffer): Segment[] | null {
  const segments: Segment[] = [{ marker: 0xd8, start: 0, end: 2 }];
  let at = 2;
  for (;;) {
    if (bytes.readUInt8(at) !== 0xff) return null;
    while (bytes.readUInt8(at + 1) === 0xff) at++;
    const marker = bytes.readUInt8(at + 1);
    if (marker === 0xd9) {
      segments.push({ marker, start: at, end: at + 2 });
      return segments;
    }
    let end = at + 2 + bytes.readUInt16BE(at + 2);
    if (marker === 0xda) {
      // Pixels run to the next marker; FF00 is a plain FF in them and FFD0–FFD7 are part of them.
      for (;;) {
        end = bytes.indexOf(0xff, end);
        if (end < 0) return null;
        const next = bytes.readUInt8(end + 1);
        if (next !== 0 && next !== 0xff && (next < 0xd0 || next > 0xd7)) break;
        end += next === 0xff ? 1 : 2;
      }
    }
    segments.push({ marker, start: at, end });
    at = end;
  }
}

/** SOF0–SOF15, which hold the size, without the three other markers in that range. */
const isFrame = (marker: number) =>
  marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);

function jpegSize(bytes: Buffer): ImageSize | null {
  const segments = jpegSegments(bytes);
  const frame = segments?.find((s) => isFrame(s.marker));
  if (!frame || !segments!.some((s) => s.marker === 0xda)) return null;
  return {
    height: bytes.readUInt16BE(frame.start + 5),
    width: bytes.readUInt16BE(frame.start + 7),
  };
}

/** Which way up the photo is (1–8), from its Exif segment. */
function orientation(exif: Buffer): number {
  const tiff = exif.subarray(10); // marker, length, "Exif\0\0"
  try {
    const little = tiff.toString('latin1', 0, 2) === 'II';
    const u16 = (at: number) => (little ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at));
    const u32 = (at: number) => (little ? tiff.readUInt32LE(at) : tiff.readUInt32BE(at));
    const directory = u32(4);
    for (let i = 0; i < u16(directory); i++) {
      const entry = directory + 2 + i * 12;
      if (u16(entry) === 0x0112) return u16(entry + 8);
    }
  } catch {
    // Unreadable metadata: the right way up.
  }
  return 1;
}

/** An Exif segment that holds the orientation and nothing else. */
const orientationSegment = (value: number) =>
  Buffer.from([
    ...[0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0],
    ...[0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1],
    ...[0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, value, 0, 0, 0, 0, 0, 0],
  ]);

/**
 * A whole JPEG without what a camera or an editor wrote into it, such as where the photo was taken.
 * Its pixels, colors (JFIF, the color profile, Adobe's) and which way up it is are kept.
 */
export function stripJpeg(bytes: Buffer): Buffer {
  const segments = jpegSegments(bytes);
  if (!segments) return bytes;
  const starts = (s: Segment, text: string) =>
    bytes.toString('latin1', s.start + 4, s.start + 4 + text.length) === text;
  const kept = segments.filter((s) =>
    !(s.marker >= 0xe0 && s.marker <= 0xef) && s.marker !== 0xfe
      ? true
      : s.marker === 0xe0
        ? starts(s, 'JFIF')
        : s.marker === 0xe2
          ? starts(s, 'ICC_PROFILE')
          : s.marker === 0xee && starts(s, 'Adobe'),
  );
  const parts = kept.map((s) => bytes.subarray(s.start, s.end));
  const exif = segments.find((s) => s.marker === 0xe1 && starts(s, 'Exif\0\0'));
  const turned = exif ? orientation(bytes.subarray(exif.start, exif.end)) : 1;
  // After JFIF, which has to come first.
  if (turned > 1 && turned <= 8) {
    parts.splice(kept[1]?.marker === 0xe0 ? 2 : 1, 0, orientationSegment(turned));
  }
  return Buffer.concat(parts);
}
