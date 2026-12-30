import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { diffSnapshots, sameValue, type IssueSnapshot } from './history-diff';

const base: IssueSnapshot = {
  team: { key: 'TSK', name: 'Tasks', identifier: 'TSK-12' },
  title: 'Gift',
  description: null,
  status: { name: 'Todo', type: 'unstarted' },
  priority: 0,
  assignee: null,
  dueDate: null,
  dueTime: null,
  target: null,
  project: null,
  milestone: null,
  labels: ['a', 'b'],
};

describe('diffSnapshots', () => {
  it('records nothing when nothing changed', () => {
    assert.deepEqual(diffSnapshots(base, { ...base }), []);
  });

  it('records an assignee: set, swap between agents, clear', () => {
    const claude: IssueSnapshot = { ...base, assignee: { name: 'Claude', kind: 'agent' } };
    const me: IssueSnapshot = { ...base, assignee: { name: 'Me', kind: 'person' } };
    assert.deepEqual(diffSnapshots(base, claude), [
      { field: 'assignee', from: null, to: claude.assignee },
    ]);
    assert.deepEqual(diffSnapshots(claude, me), [
      { field: 'assignee', from: claude.assignee, to: me.assignee },
    ]);
    assert.deepEqual(diffSnapshots(me, base), [{ field: 'assignee', from: me.assignee, to: null }]);
    assert.deepEqual(diffSnapshots(claude, { ...claude }), []);
  });

  it('records the target as tokens: set, change, clear', () => {
    const nov: IssueSnapshot = { ...base, target: '2026-11' };
    const q4: IssueSnapshot = { ...base, target: '2026-Q4' };
    assert.deepEqual(diffSnapshots(base, nov), [{ field: 'target', from: null, to: '2026-11' }]);
    assert.deepEqual(diffSnapshots(nov, q4), [{ field: 'target', from: '2026-11', to: '2026-Q4' }]);
    assert.deepEqual(diffSnapshots(q4, base), [{ field: 'target', from: '2026-Q4', to: null }]);
  });

  it('keeps the target and due date apart', () => {
    const after: IssueSnapshot = { ...base, dueDate: '2026-12-15', target: '2026-Q4' };
    assert.deepEqual(diffSnapshots(base, after), [
      { field: 'dueDate', from: null, to: '2026-12-15' },
      { field: 'target', from: null, to: '2026-Q4' },
    ]);
  });

  it('treats an empty description like none', () => {
    assert.deepEqual(diffSnapshots(base, { ...base, description: '' }), []);
  });

  it('records each changed field, status first', () => {
    const after: IssueSnapshot = {
      ...base,
      priority: 2,
      status: { name: 'Done', type: 'completed' },
      description: 'x',
      project: { name: 'P' },
    };
    assert.deepEqual(diffSnapshots(base, after), [
      { field: 'status', from: base.status, to: after.status },
      { field: 'description', from: null, to: null },
      { field: 'priority', from: 0, to: 2 },
      { field: 'project', from: null, to: { name: 'P' } },
    ]);
  });

  it('records labels as added and removed', () => {
    assert.deepEqual(diffSnapshots(base, { ...base, labels: ['b', 'c'] }), [
      { field: 'labels', from: null, to: { added: ['c'], removed: ['a'] } },
    ]);
  });

  it('records a due time change alongside a set due date', () => {
    const after: IssueSnapshot = { ...base, dueDate: '2026-09-24', dueTime: '14:30' };
    assert.deepEqual(diffSnapshots(base, after), [
      { field: 'dueDate', from: null, to: '2026-09-24' },
      { field: 'dueTime', from: null, to: '14:30' },
    ]);
  });

  it('suppresses the due time entry when the due date is cleared', () => {
    const before: IssueSnapshot = { ...base, dueDate: '2026-09-24', dueTime: '14:30' };
    const after: IssueSnapshot = { ...base, dueDate: null, dueTime: null };
    assert.deepEqual(diffSnapshots(before, after), [
      { field: 'dueDate', from: '2026-09-24', to: null },
    ]);
  });

  it('records a team move first, with both identifiers', () => {
    const team = { key: 'ENG', name: 'Engineering', identifier: 'ENG-3' };
    const after: IssueSnapshot = { ...base, team, status: { name: 'Backlog', type: 'backlog' } };
    assert.deepEqual(diffSnapshots(base, after), [
      { field: 'team', from: base.team, to: team },
      { field: 'status', from: base.status, to: after.status },
    ]);
  });
});

describe('sameValue', () => {
  it('compares snapshots by value', () => {
    assert.ok(sameValue({ name: 'P' }, { name: 'P' }));
    assert.ok(sameValue(null, null));
    assert.ok(!sameValue(null, { name: 'P' }));
  });
});
