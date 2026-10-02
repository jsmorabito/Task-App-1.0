import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addMonths, monthGrid } from './dates';

test('monthGrid starts on the Sunday on or before the 1st and spans 6 weeks', () => {
  const grid = monthGrid('2026-10-14'); // Oct 1 2026 is a Thursday
  assert.equal(grid.length, 42);
  assert.equal(grid[0], '2026-09-27');
  assert.equal(grid[4], '2026-10-01');
  assert.equal(grid[41], '2026-11-07');
});

test('monthGrid of a month starting on Sunday starts on the 1st', () => {
  assert.equal(monthGrid('2026-11-30')[0], '2026-11-01');
});

test('addMonths lands on the 1st and crosses years', () => {
  assert.equal(addMonths('2026-01-31', 1), '2026-02-01');
  assert.equal(addMonths('2026-12-15', 1), '2027-01-01');
  assert.equal(addMonths('2026-01-15', -1), '2025-12-01');
});
