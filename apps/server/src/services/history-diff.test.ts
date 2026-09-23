import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { diffSnapshots, sameValue, type IssueSnapshot } from './history-diff';

const base: IssueSnapshot = {
  title: 'Gift',
  description: null,
  status: { name: 'Todo', type: 'unstarted' },
  priority: 0,
  dueDate: null,
  project: null,
  milestone: null,
  labels: ['a', 'b'],
};

describe('diffSnapshots', () => {
  it('records nothing when nothing changed', () => {
    assert.deepEqual(diffSnapshots(base, { ...base }), []);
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
});

describe('sameValue', () => {
  it('compares snapshots by value', () => {
    assert.ok(sameValue({ name: 'P' }, { name: 'P' }));
    assert.ok(sameValue(null, null));
    assert.ok(!sameValue(null, { name: 'P' }));
  });
});
