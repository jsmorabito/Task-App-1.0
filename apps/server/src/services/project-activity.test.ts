import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeFeed, progressPercent, updateSnapshot } from './project-activity-feed';

test('progressPercent rounds to a whole number', () => {
  assert.equal(progressPercent(5, 10), 50);
  assert.equal(progressPercent(1, 3), 33);
  assert.equal(progressPercent(2, 3), 67);
  assert.equal(progressPercent(10, 10), 100);
});

test('progressPercent is 0 with no issues', () => {
  assert.equal(progressPercent(0, 0), 0);
});

const at = (d: string) => new Date(`2026-09-${d}T12:00:00Z`);

test('mergeFeed interleaves comments and updates, newest first', () => {
  const feed = mergeFeed(
    [
      { id: 'c1', createdAt: at('10') },
      { id: 'c2', createdAt: at('15') },
    ],
    [{ id: 'u1', createdAt: at('14') }],
  );
  assert.deepEqual(
    feed.map((e) => [e.kind, e.id]),
    [
      ['comment', 'c2'],
      ['update', 'u1'],
      ['comment', 'c1'],
    ],
  );
});

test('mergeFeed caps the list at the limit, keeping the newest', () => {
  const comments = Array.from({ length: 5 }, (_, i) => ({
    id: `c${i}`,
    createdAt: at(`0${i + 1}`),
  }));
  const feed = mergeFeed(comments, [], 3);
  assert.deepEqual(
    feed.map((e) => e.id),
    ['c4', 'c3', 'c2'],
  );
});

test('mergeFeed of nothing is empty', () => {
  assert.deepEqual(mergeFeed([], []), []);
});

test('updateSnapshot of a first update has no previous', () => {
  assert.deepEqual(updateSnapshot(50, undefined), {
    progress: 50,
    previousProgress: null,
    previousAt: null,
  });
});

test("updateSnapshot copies the previous update's progress and time", () => {
  assert.deepEqual(updateSnapshot(62, { progress: 47, createdAt: at('14') }), {
    progress: 62,
    previousProgress: 47,
    previousAt: at('14'),
  });
});
