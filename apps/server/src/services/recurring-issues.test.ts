import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRecurringIssueInput } from './schemas';

// Pure schema-level checks (no DB needed) for the two rejections `createRecurringIssueInput`
// itself enforces; DB-backed behavior (mismatched project/milestone, pause/resume, spawning) is in
// recurring-issues.db.test.ts.

const valid = {
  title: 'Water the plants',
  firstDueDate: '2026-01-01',
  intervalCount: 1,
  intervalUnit: 'week' as const,
};

test('rejects a blank title', () => {
  assert.throws(() => createRecurringIssueInput.parse({ ...valid, title: '  ' }));
});

test('rejects a non-positive interval count', () => {
  assert.throws(() => createRecurringIssueInput.parse({ ...valid, intervalCount: 0 }));
  assert.throws(() => createRecurringIssueInput.parse({ ...valid, intervalCount: -1 }));
});

test('accepts a minimal template', () => {
  assert.deepEqual(createRecurringIssueInput.parse(valid), valid);
});
