import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays, addMonths, addWeeks, addYears } from './dates';

test('addDays/addWeeks', () => {
  assert.equal(addDays('2026-01-01', 1), '2026-01-02');
  assert.equal(addWeeks('2026-01-01', 1), '2026-01-08');
});

test('addMonths rolls a missing day forward', () => {
  // 2026 is not a leap year, so Feb has 28 days: Jan 31 + 1 month overflows into March.
  assert.equal(addMonths('2026-01-31', 1), '2026-03-03');
  assert.equal(addMonths('2026-01-15', 1), '2026-02-15');
});

test('addYears rolls a missing leap day forward', () => {
  // 2025 is not a leap year, so Feb 29 doesn't exist: overflows into March.
  assert.equal(addYears('2024-02-29', 1), '2025-03-01');
  assert.equal(addYears('2026-01-15', 1), '2027-01-15');
});
