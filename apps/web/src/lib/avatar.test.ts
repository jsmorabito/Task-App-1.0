import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isBlank, svgSize } from './avatar';

test('an SVG keeps its own size', () => {
  assert.deepEqual(svgSize('200', '120px', '0 0 10 10'), [200, 120]);
  assert.deepEqual(svgSize('1in', '72pt', null), [96, 96]);
});

test('a missing or relative size comes from the viewBox', () => {
  assert.deepEqual(svgSize(null, null, '0 0 200 100'), [512, 256]);
  assert.deepEqual(svgSize('100%', '100%', '0,0,100,200'), [256, 512]);
  assert.deepEqual(svgSize('50', null, '0 0 200 100'), [50, 25]);
  assert.deepEqual(svgSize(null, '1em', null), [512, 512]);
  assert.deepEqual(svgSize('0', '0', '0 0 0 0'), [512, 512]);
});

test('a picture is blank when every pixel is transparent', () => {
  assert.equal(isBlank([255, 255, 255, 0, 0, 0, 0, 0]), true);
  assert.equal(isBlank([0, 0, 0, 0, 0, 0, 0, 1]), false);
});
