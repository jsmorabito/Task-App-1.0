import assert from 'node:assert/strict';
import { describe, it, test } from 'node:test';
import { addMonths, monthGrid, targetState } from './dates';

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

describe('targetState', () => {
  const today = '2026-10-03';
  it('counts down to a day as dueState does', () => {
    assert.equal(targetState('2026-10-06', today)?.label, 'Due in 3 days');
  });
  it('names a coarser period until it is over', () => {
    assert.equal(targetState('2026-Q4', today)?.label, 'Due this quarter');
    assert.equal(targetState('2026-11', today)?.label, 'Due next month');
    assert.equal(targetState('2027-H1', today)?.label, 'Due H1 2027');
    assert.equal(targetState('2026-Q4', '2026-12-31')?.overdue, false);
  });
  it('counts days overdue from the period end', () => {
    const s = targetState('2026-09', today);
    assert.equal(s?.overdue, true);
    assert.equal(s?.label, '3 days overdue');
  });
  it('is null without a target', () => {
    assert.equal(targetState(null, today), null);
  });
});
