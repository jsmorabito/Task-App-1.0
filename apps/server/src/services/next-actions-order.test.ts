import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Candidate, isParked, nextActionOrder, pickNextAction } from './next-actions-order';

let n = 0;
const issue = (over: Partial<Candidate>): Candidate => ({
  stateType: 'unstarted',
  milestoneOrder: null,
  milestoneCreatedAt: null,
  priority: 0,
  dueDate: null,
  number: ++n,
  id: `id-${n}`,
  ...over,
});

test('started beats sequence', () => {
  const urgentFirstMilestone = issue({ priority: 1, milestoneOrder: 1 });
  const startedLow = issue({ stateType: 'started', priority: 4 });
  assert.equal(pickNextAction([urgentFirstMilestone, startedLow]), startedLow);
});

test('milestone order before priority; no milestone last', () => {
  const urgentSecond = issue({ priority: 1, milestoneOrder: 2 });
  const lowFirst = issue({ priority: 4, milestoneOrder: 1 });
  const urgentNone = issue({ priority: 1 });
  assert.equal(pickNextAction([urgentNone, urgentSecond, lowFirst]), lowFirst);
  assert.equal(pickNextAction([urgentNone, urgentSecond]), urgentSecond);
});

test('equal milestone order breaks on the milestone created first', () => {
  const later = issue({ milestoneOrder: 1, milestoneCreatedAt: new Date('2026-02-01') });
  const earlier = issue({ milestoneOrder: 1, milestoneCreatedAt: new Date('2026-01-01') });
  assert.equal(pickNextAction([later, earlier]), earlier);
});

test('no priority sorts after low', () => {
  const none = issue({ priority: 0 });
  const low = issue({ priority: 4 });
  assert.equal(pickNextAction([none, low]), low);
});

test('due date ascending, none last, then number', () => {
  const undated = issue({});
  const later = issue({ dueDate: '2026-10-09' });
  const sooner = issue({ dueDate: '2026-10-03' });
  assert.equal(pickNextAction([undated, later, sooner]), sooner);
  const a = issue({});
  const b = issue({});
  assert.ok(nextActionOrder(a, b) < 0);
});

test('nothing eligible', () => {
  assert.equal(pickNextAction([]), null);
});

test('a future target parks an unstarted issue', () => {
  const today = '2026-10-03';
  assert.equal(isParked({ stateType: 'unstarted', target: '2027-Q1' }, today), true);
  assert.equal(isParked({ stateType: 'unstarted', target: '2026-Q4' }, today), false);
  assert.equal(isParked({ stateType: 'unstarted', target: '2026-09' }, today), false);
  assert.equal(isParked({ stateType: 'unstarted', target: null }, today), false);
  assert.equal(isParked({ stateType: 'started', target: '2027' }, today), false);
});

test("a parked issue becomes eligible on its period's first day", () => {
  const issue = { stateType: 'unstarted' as const, target: '2026-11' };
  assert.equal(isParked(issue, '2026-10-31'), true);
  assert.equal(isParked(issue, '2026-11-01'), false);
});
