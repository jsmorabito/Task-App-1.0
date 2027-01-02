import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isPastDue, upcomingGroups } from './issueOrder';
import type { StateType } from './meta';

let n = 0;
const issue = (over: {
  dueDate?: string;
  targetDate?: string;
  type?: string;
  priority?: number;
}) => ({
  number: ++n,
  priority: over.priority ?? 0,
  sortOrder: 0,
  dueDate: over.dueDate ?? null,
  targetDate: over.targetDate ?? null,
  state: { type: (over.type ?? 'unstarted') as StateType },
});
const keys = (groups: { key: string; issues: { number: number }[] }[]) =>
  groups.map((g) => `${g.key}:${g.issues.map((i) => i.number).join(',')}`);

test('target-only issues come after the dated days, by period end', () => {
  n = 0;
  const today = '2026-10-03';
  const groups = upcomingGroups(
    [
      issue({ targetDate: '2027-Q1' }), // 1
      issue({ targetDate: '2026-11' }), // 2
      issue({ dueDate: '2026-10-05' }), // 3
      issue({ targetDate: '2026-11', priority: 1 }), // 4
    ],
    today,
  );
  assert.deepEqual(keys(groups), ['2026-10-05:3', 'target:2026-11:4,2', 'target:2027-Q1:1']);
});

test('a due date wins over a target', () => {
  n = 0;
  const groups = upcomingGroups(
    [issue({ targetDate: '2026-11', dueDate: '2026-10-08' })],
    '2026-10-03',
  );
  assert.deepEqual(keys(groups), ['2026-10-08:1']);
});

test('a missed target joins Overdue, by how late', () => {
  n = 0;
  const groups = upcomingGroups(
    [
      issue({ targetDate: '2026-11' }), // 1: ended Nov 30
      issue({ dueDate: '2026-11-15' }), // 2
      issue({ targetDate: '2026-Q4' }), // 3: not over yet
    ],
    '2026-12-01',
  );
  assert.deepEqual(keys(groups), ['overdue:2,1', 'target:2026-Q4:3']);
});

test('finished and canceled issues are left out', () => {
  n = 0;
  const groups = upcomingGroups(
    [
      issue({ targetDate: '2026-11', type: 'completed' }),
      issue({ targetDate: '2026-11', type: 'canceled' }),
    ],
    '2026-10-03',
  );
  assert.deepEqual(groups, []);
});

test('only an open issue with a date before today is past due', () => {
  const today = '2026-10-03';
  assert.equal(isPastDue(issue({ dueDate: '2026-10-02' }), today), true);
  assert.equal(isPastDue(issue({ dueDate: '2026-10-03' }), today), false);
  assert.equal(isPastDue(issue({}), today), false);
  assert.equal(isPastDue(issue({ dueDate: '2026-10-02', type: 'completed' }), today), false);
  assert.equal(isPastDue(issue({ dueDate: '2026-10-02', type: 'canceled' }), today), false);
});
