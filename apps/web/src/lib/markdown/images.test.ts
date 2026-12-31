import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  imageMarkdown,
  isAnimated,
  isImagePath,
  nameImages,
  splitImages,
  uploadSize,
} from './images';

const ID = '0b7c2f1e-1111-4222-8333-444455556666';
const SRC = `/files/${ID}`;

test('only an uploaded image’s own address is an image', () => {
  assert.ok(isImagePath(SRC));
  for (const other of [
    `https://example.com${SRC}`,
    `//example.com${SRC}`,
    `${SRC}/x`,
    `${SRC}?x=1`,
    '/files/1',
    '/files/../auth/session',
    'https://example.com/pixel.png',
  ]) {
    assert.ok(!isImagePath(other), other);
    assert.deepEqual(splitImages(`![a](${other})`), [{ text: `![a](${other})` }]);
  }
});

test('imageMarkdown: the file name describes it, without breaking the Markdown', () => {
  assert.equal(imageMarkdown(ID, 'Login error.png'), `![Login error](${SRC})`);
  assert.equal(imageMarkdown(ID, 'a[1]](x)\n*b*.jpeg'), `![a 1 (x) b](${SRC})`);
  assert.equal(imageMarkdown(ID, '.png'), `![image](${SRC})`);
  for (const name of ['a[1]](x)\n*b*.jpeg', '\\', ']]]', 'ünï (2).webp']) {
    const parts = splitImages(imageMarkdown(ID, name));
    assert.equal(parts.length, 1);
    assert.ok('src' in parts[0]! && parts[0].src === SRC, name);
  }
});

test('splitImages: text and images in order, without the line breaks around an image', () => {
  assert.deepEqual(splitImages('just text\n\nmore'), [{ text: 'just text\n\nmore' }]);
  assert.deepEqual(splitImages(`before\n![a](${SRC})\n![](${SRC})\nafter\n`), [
    { text: 'before' },
    { src: SRC, alt: 'a' },
    { src: SRC, alt: '' },
    { text: 'after\n' },
  ]);
  assert.deepEqual(splitImages(`see ![x \\] y](${SRC}) here`), [
    { text: 'see ' },
    { src: SRC, alt: 'x ] y' },
    { text: ' here' },
  ]);
});

test('nameImages: a one-line preview has no address in it', () => {
  assert.equal(nameImages(`look: ![shot](${SRC}) ok`), 'look: (image) ok');
});

test('uploadSize: photos shrink to 2000px, and nothing is enlarged', () => {
  assert.deepEqual(uploadSize(4000, 3000), { width: 2000, height: 1500 });
  assert.deepEqual(uploadSize(3000, 4000), { width: 1500, height: 2000 });
  assert.deepEqual(uploadSize(800, 600), { width: 800, height: 600 });
});

test('uploadSize: a long screenshot stays wide enough to read, within what a canvas holds', () => {
  assert.deepEqual(uploadSize(1440, 12000), { width: 1200, height: 10000 });
  assert.deepEqual(uploadSize(1170, 2532), { width: 1170, height: 2532 });
  assert.deepEqual(uploadSize(12000, 1440), { width: 10000, height: 1200 });
  for (const [w, h] of [
    [1440, 60000],
    [100, 60000],
    [9000, 9000],
    [60000, 1],
  ] as const) {
    const { width, height } = uploadSize(w, h);
    assert.ok(width >= 1 && height >= 1 && Math.max(width, height) <= 16000, `${w}x${h}`);
    assert.ok(width * height <= 16_100_000, `${w}x${h}`);
  }
});

test('isAnimated: only a PNG or WebP that says so', () => {
  const bytes = (...parts: (string | number[])[]) =>
    new Uint8Array(
      Buffer.concat(
        parts.map((p) => (typeof p === 'string' ? Buffer.from(p, 'latin1') : Buffer.from(p))),
      ),
    );
  const chunk = (name: string, size: number) =>
    bytes([0, 0, 0, size], name, new Array(size + 4).fill(0));
  const png = (...names: string[]) =>
    bytes('\x89PNG\r\n\x1a\n', [...chunk('IHDR', 13)], ...names.map((n) => [...chunk(n, 8)]));
  assert.ok(isAnimated(png('acTL', 'IDAT')));
  assert.ok(isAnimated(png('gAMA', 'acTL', 'IDAT')));
  assert.ok(!isAnimated(png('IDAT')));
  assert.ok(!isAnimated(png('IDAT', 'acTL')));
  const webp = (kind: string, flags: number) =>
    bytes('RIFF', [0, 0, 0, 0], 'WEBP', kind, [10, 0, 0, 0], [flags, 0, 0, 0]);
  assert.ok(isAnimated(webp('VP8X', 0x02)));
  assert.ok(isAnimated(webp('VP8X', 0x12)));
  assert.ok(!isAnimated(webp('VP8X', 0x10)));
  assert.ok(!isAnimated(webp('VP8 ', 0x02)));
  // Cut short, or not an image at all.
  for (const other of [bytes(''), bytes('RIFF'), bytes('\x89PNG'), bytes('hello world, hello')]) {
    assert.ok(!isAnimated(other));
  }
});
