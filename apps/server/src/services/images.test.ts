import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getTableColumns, getTableName, is } from 'drizzle-orm';
import { PgTable } from 'drizzle-orm/pg-core';
import { schema } from '../db';
import { IMAGE_TEXTS, sniffImage } from './images';

const file = (...parts: (string | number[])[]) =>
  Buffer.concat(
    parts.map((p) => (typeof p === 'string' ? Buffer.from(p, 'latin1') : Buffer.from(p))),
  );

test('sniffImage: the type comes from the bytes', () => {
  assert.equal(sniffImage(file('\x89PNG\r\n\x1a\n', 'rest')), 'image/png');
  assert.equal(sniffImage(file([0xff, 0xd8, 0xff, 0xe0], 'JFIF')), 'image/jpeg');
  assert.equal(sniffImage(file('RIFF', [1, 2, 3, 4], 'WEBPVP8 ')), 'image/webp');
  assert.equal(sniffImage(file('GIF89a')), 'image/gif');
  assert.equal(sniffImage(file('GIF87a')), 'image/gif');
});

test('sniffImage: anything else is refused', () => {
  for (const other of [
    '',
    '\x89PNG',
    'GIF',
    'GIF90a',
    'RIFF....WAVE',
    '<svg xmlns="http://www.w3.org/2000/svg"/>',
    '<!DOCTYPE html>',
    '%PDF-1.7',
    ' \x89PNG\r\n\x1a\n',
  ]) {
    assert.equal(sniffImage(file(other)), null, JSON.stringify(other));
  }
});

test('IMAGE_TEXTS: every description and body, or the cleanup would delete images it shows', () => {
  // Shown as plain text, never through the Markdown editor.
  const plain = ['labels.description', 'issue_resources.description'];
  const all = Object.values(schema)
    .filter((t) => is(t, PgTable))
    .flatMap((t) => Object.values(getTableColumns(t as PgTable)))
    .filter((c) => ['description', 'body'].includes(c.name))
    .map((c) => `${getTableName(c.table)}.${c.name}`);
  const scanned = IMAGE_TEXTS.map((c) => `${getTableName(c.table)}.${c.name}`);
  assert.deepEqual([...scanned, ...plain].sort(), all.sort());
});
