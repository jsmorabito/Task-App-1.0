import assert from 'node:assert/strict';
import { test } from 'node:test';
import { crc32, deflateSync } from 'node:zlib';
import { imageSize, stripJpeg } from './image-file';

// 6×4, written by macOS.
const JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQAASABIAAD/4QBMRXhpZgAATU0AKgAAAAgAAYdpAAQAAAABAAAAGgAAAAAAA6ABAAMAAAABAAEAAKACAAQAAAABAAAABqADAAQAAAABAAAABAAAAAD/7QA4UGhvdG9zaG9wIDMuMAA4QklNBAQAAAAAAAA4QklNBCUAAAAAABDUHYzZjwCyBOmACZjs+EJ+/8AAEQgABAAGAwEiAAIRAQMRAf/EAB8AAAEFAQEBAQEBAAAAAAAAAAABAgMEBQYHCAkKC//EALUQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+v/EAB8BAAMBAQEBAQEBAQEAAAAAAAABAgMEBQYHCAkKC//EALURAAIBAgQEAwQHBQQEAAECdwABAgMRBAUhMQYSQVEHYXETIjKBCBRCkaGxwQkjM1LwFWJy0QoWJDThJfEXGBkaJicoKSo1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoKDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uLj5OXm5+jp6vLz9PX29/j5+v/bAEMAAgICAgICAwICAwUDAwMFBgUFBQUGCAYGBgYGCAoICAgICAgKCgoKCgoKCgwMDAwMDA4ODg4ODw8PDw8PDw8PD//bAEMBAgICBAQEBwQEBxALCQsQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEP/dAAQAAf/aAAwDAQACEQMRAD8A+Z6KKKAP/9k=',
  'base64',
);
const WEBP = Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA', 'base64');
const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

function chunk(name: string, data: Buffer) {
  const body = Buffer.concat([Buffer.from(name), data]);
  const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
  length.writeUInt32BE(data.length);
  sum.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, sum]);
}
function png(width: number, height: number) {
  const header = Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0]);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  return Buffer.concat([
    Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.alloc((1 + Math.ceil(width / 8)) * height))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const whole: [string, Buffer, number, number][] = [
  ['image/png', png(1200, 10_000), 1200, 10_000],
  ['image/jpeg', JPEG, 6, 4],
  ['image/webp', WEBP, 1, 1],
  ['image/gif', GIF, 1, 1],
];

for (const [mime, bytes, width, height] of whole) {
  test(`imageSize: ${mime}, and nothing for one cut off anywhere`, () => {
    assert.deepEqual(imageSize(bytes, mime), { width, height });
    // The last byte of a GIF is only its trailer, which may be missing.
    const least = mime === 'image/gif' ? bytes.length - 1 : bytes.length;
    for (let end = 0; end < least; end++) {
      assert.equal(imageSize(bytes.subarray(0, end), mime), null, `cut at ${end}`);
    }
  });
}

test('imageSize: a PNG with a wrong byte is damaged', () => {
  const bytes = png(8, 8);
  bytes[45]! ^= 1;
  assert.equal(imageSize(bytes, 'image/png'), null);
});

/** Exif as a phone writes it, little-endian: which way up, and where. */
function exif(turned: number) {
  const body = Buffer.concat([
    Buffer.from('Exif\0\0II*\0\x08\0\0\0\x01\0\x12\x01\x03\0\x01\0\0\0', 'latin1'),
    Buffer.from([turned, 0, 0, 0, 0, 0, 0, 0]),
    Buffer.from('GPS 40.7128N 74.0060W'),
  ]);
  const head = Buffer.from([0xff, 0xe1, 0, 0]);
  head.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([head, body]);
}

test('stripJpeg: the place goes, the photo and which way up it is stay', () => {
  const photo = Buffer.concat([JPEG.subarray(0, 2), exif(6), JPEG.subarray(2)]);
  // Phones put a second photo, with the same metadata, after the end of the first.
  const stripped = stripJpeg(Buffer.concat([photo, photo]));
  assert.ok(!stripped.includes('GPS'));
  assert.deepEqual(imageSize(stripped, 'image/jpeg'), { width: 6, height: 4 });
  assert.equal(stripped.indexOf(Buffer.from([0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6])) > 0, true);
  const scan = (b: Buffer) => b.subarray(b.indexOf(Buffer.from([0xff, 0xda])), b.length);
  assert.deepEqual(scan(stripped), scan(JPEG));
  assert.deepEqual(stripJpeg(stripped), stripped);
});

test('stripJpeg: no direction is written for one that is the right way up', () => {
  const photo = Buffer.concat([JPEG.subarray(0, 2), exif(1), JPEG.subarray(2)]);
  assert.ok(!stripJpeg(photo).includes('Exif'));
});
