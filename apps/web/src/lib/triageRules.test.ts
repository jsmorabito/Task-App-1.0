import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeRule, either } from './triageRules';

test('either joins with commas and a last word', () => {
  assert.equal(either([]), '');
  assert.equal(either(['a']), 'a');
  assert.equal(either(['a', 'b']), 'a or b');
  assert.equal(either(['a', 'b', 'c'], 'and'), 'a, b and c');
});

test('describeRule reads conditions then actions', () => {
  assert.equal(
    describeRule({
      conditions: [
        { field: 'source', anyOf: ['mcp', 'generic'] },
        { field: 'text', in: 'title', anyOf: ['buy', 'order'] },
      ],
      actions: [
        { type: 'accept' },
        { type: 'addLabels', names: ['Groceries', 'Home'] },
        { type: 'priority', value: 2 },
      ],
    }),
    'From Claude or Generic webhook · title contains “buy” or “order” → accept, label Groceries and Home, priority High',
  );
});

test('describeRule covers every issue, label tests and gone targets', () => {
  assert.equal(
    describeRule({
      conditions: [],
      actions: [{ type: 'route', teamId: 't', teamName: 'Music' }],
    }),
    'Every issue → route to Music',
  );
  assert.equal(
    describeRule({
      conditions: [
        { field: 'labels', op: 'none', anyOf: ['Bug', 'Idea'] },
        { field: 'text', in: 'either', anyOf: ['crash'] },
        { field: 'priority', anyOf: [0] },
      ],
      actions: [
        { type: 'route', teamId: 't', teamName: null },
        { type: 'assignee', assigneeId: null },
        { type: 'project', projectId: 'p', projectName: null },
        { type: 'accept', stateId: 's', stateName: 'Todo' },
      ],
    }),
    'Has none of Bug and Idea · title or description contains “crash” · priority No priority → route to a deleted team, unassign, project a deleted project, accept into Todo',
  );
});
