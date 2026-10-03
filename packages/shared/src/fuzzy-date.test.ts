import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compareTargets,
  formatFuzzy,
  formatRange,
  fuzzyEnd,
  fuzzyStart,
  isOverdue,
  parseFuzzy,
  relativeFuzzy,
  shiftFuzzy,
  startsAfter,
  toToken,
} from './fuzzy-date';

test('each resolution parses', () => {
  assert.equal(parseFuzzy('2026-10-15')?.resolution, 'day');
  assert.equal(parseFuzzy('2026-11')?.resolution, 'month');
  assert.equal(parseFuzzy('2026-Q4')?.resolution, 'quarter');
  assert.equal(parseFuzzy('2026-H2')?.resolution, 'half');
  assert.equal(parseFuzzy('2026')?.resolution, 'year');
});

test('invalid tokens', () => {
  for (const t of [
    '2026-Q5',
    '2026-H3',
    '2026-13',
    '2026-00',
    '2026-02-30',
    '2026-1',
    'next month',
    '',
    '2026-q4',
  ])
    assert.equal(parseFuzzy(t), null, t);
  assert.ok(parseFuzzy('2028-02-29'));
});

test('period bounds', () => {
  assert.deepEqual(parseFuzzy('2026-Q4'), {
    resolution: 'quarter',
    start: '2026-10-01',
    end: '2026-12-31',
  });
  assert.equal(fuzzyEnd('2026-02'), '2026-02-28');
  assert.equal(fuzzyStart('2026-H2'), '2026-07-01');
  assert.equal(fuzzyEnd('2026-H1'), '2026-06-30');
  assert.equal(fuzzyEnd('2026'), '2026-12-31');
  assert.equal(fuzzyStart('2026-11-20'), '2026-11-20');
});

test('anchors round-trip to the token', () => {
  for (const t of ['2026-10-15', '2026-11', '2026-Q4', '2026-H2', '2026', '2027-Q1']) {
    const p = parseFuzzy(t)!;
    assert.equal(toToken(p.start, p.resolution), t);
    assert.equal(toToken(p.end, p.resolution), t);
  }
});

test('sorting targets by last day', () => {
  assert.ok(compareTargets('2026-11-20', '2026-11') < 0);
  assert.ok(compareTargets('2026-12', '2026-Q4') < 0);
  assert.ok(compareTargets('2027-Q1', '2026') > 0);
});

test('overdue only after the period ends', () => {
  assert.equal(isOverdue('2026-Q4', '2026-12-31'), false);
  assert.equal(isOverdue('2026-Q4', '2027-01-01'), true);
  assert.equal(isOverdue('2026-10-02', '2026-10-03'), true);
});

test('starts after', () => {
  assert.equal(startsAfter('2027-Q1', '2026-10-03'), true);
  assert.equal(startsAfter('2026-Q4', '2026-10-03'), false);
  assert.equal(startsAfter('2026-11', '2026-11-01'), false);
});

test('labels', () => {
  const today = '2026-10-03';
  assert.deepEqual(
    ['2026-10-15', '2026-11', '2026-Q4', '2026-H2', '2026'].map((t) => formatFuzzy(t, today)),
    ['Oct 15', 'Nov', 'Q4 2026', 'H2 2026', '2026'],
  );
  assert.equal(formatFuzzy('2027-02', today), 'Feb 2027');
  assert.equal(formatFuzzy('2027-02-05', today), 'Feb 5 2027');
  assert.equal(formatRange('2026-06-29', '2026-H2', today), 'Jun 29 → H2 2026');
  assert.equal(formatRange(null, '2026-H2', today), 'H2 2026');
  assert.equal(formatRange(null, null, today), '');
});

test('relative headings', () => {
  const today = '2026-10-03';
  assert.equal(relativeFuzzy('2026-10', today), 'This month');
  assert.equal(relativeFuzzy('2026-11', today), 'Next month');
  assert.equal(relativeFuzzy('2026-Q4', today), 'This quarter');
  assert.equal(relativeFuzzy('2026', today), 'This year');
  assert.equal(relativeFuzzy('2027-Q1', today), 'Q1 2027');
  assert.equal(relativeFuzzy('2027-01', '2026-12-15'), 'Next month');
});

test('shift', () => {
  assert.equal(shiftFuzzy('2026-Q4', 1), '2027-Q1');
  assert.equal(shiftFuzzy('2026-01', -1), '2025-12');
  assert.equal(shiftFuzzy('2026-H2', 1), '2027-H1');
  assert.equal(shiftFuzzy('2026', -2), '2024');
  assert.equal(shiftFuzzy('2026-12-31', 1), '2027-01-01');
});
