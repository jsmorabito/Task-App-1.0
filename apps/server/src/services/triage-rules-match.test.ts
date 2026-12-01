import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { TriageAction, TriageCondition } from '../db/schema';
import { createTriageRuleInput, triageActionInput, triageConditionInput } from './schemas';
import { matches, plan, type RuleFacts, type RuleLike } from './triage-rules-match';

const facts: RuleFacts = {
  source: 'mcp',
  title: 'Receipt from Home Depot',
  description: 'Paint and a CRASH report',
  labels: ['Bills'],
  priority: 0,
};

let n = 0;
const rule = (
  conditions: TriageCondition[],
  actions: TriageAction[],
  enabled = true,
): RuleLike => ({ id: `r${++n}`, enabled, conditions, actions });

describe('matches', () => {
  it('matches every issue with no conditions', () => {
    assert.ok(matches(rule([], [{ type: 'priority', value: 1 }]), facts));
  });

  it('is any-of within a condition, all-of across conditions', () => {
    const invoice: TriageCondition = { field: 'text', in: 'title', anyOf: ['invoice', 'receipt'] };
    assert.ok(matches(rule([invoice], []), facts));
    assert.ok(matches(rule([invoice, { field: 'source', anyOf: ['generic', 'MCP'] }], []), facts));
    assert.ok(!matches(rule([invoice, { field: 'source', anyOf: ['generic'] }], []), facts));
  });

  it('looks in the title, the description or either, ignoring case', () => {
    const crash = (where: 'title' | 'description' | 'either') =>
      matches(rule([{ field: 'text', in: where, anyOf: ['crash'] }], []), facts);
    assert.equal(crash('title'), false);
    assert.equal(crash('description'), true);
    assert.equal(crash('either'), true);
    const noDesc = { ...facts, description: null };
    assert.equal(
      matches(rule([{ field: 'text', in: 'description', anyOf: ['x'] }], []), noDesc),
      false,
    );
  });

  it('tests labels with any / none, and priority', () => {
    const any: TriageCondition = { field: 'labels', op: 'any', anyOf: ['bills', 'Bug'] };
    const none: TriageCondition = { field: 'labels', op: 'none', anyOf: ['Bills'] };
    assert.ok(matches(rule([any], []), facts));
    assert.ok(!matches(rule([none], []), facts));
    assert.ok(matches(rule([none], []), { ...facts, labels: [] }));
    assert.ok(matches(rule([{ field: 'priority', anyOf: [0, 4] }], []), facts));
    assert.ok(!matches(rule([{ field: 'priority', anyOf: [1] }], []), facts));
  });

  it('never matches a disabled rule', () => {
    assert.ok(!matches(rule([], [{ type: 'priority', value: 1 }], false), facts));
  });
});

describe('plan', () => {
  it('adds up labels across rules, once each', () => {
    const p = plan(
      [
        rule([], [{ type: 'addLabels', names: ['Bug', 'Home'] }]),
        rule([], [{ type: 'addLabels', names: ['bug', 'Urgent'] }]),
      ],
      facts,
    );
    assert.deepEqual(p.addLabels, ['Bug', 'Home', 'Urgent']);
  });

  it('keeps the first value of a single-valued field and lists the conflict', () => {
    const r1 = rule([], [{ type: 'priority', value: 2 }]);
    const r2 = rule([], [{ type: 'priority', value: 4 }]);
    const r3 = rule([], [{ type: 'priority', value: 2 }]);
    const p = plan([r1, r2, r3], facts);
    assert.equal(p.priority, 2);
    assert.deepEqual(p.conflicts, [{ ruleId: r2.id, field: 'priority', kept: 2, skipped: 4 }]);
    assert.deepEqual(p.matched, [r1.id, r2.id, r3.id]);
  });

  it('treats assignee, project and accept the same way', () => {
    const p = plan(
      [
        rule(
          [],
          [
            { type: 'assignee', assigneeId: 'a1' },
            { type: 'project', projectId: null },
            { type: 'accept' },
          ],
        ),
        rule(
          [],
          [
            { type: 'assignee', assigneeId: 'a2' },
            { type: 'project', projectId: 'p1' },
            { type: 'accept', stateId: 's1' },
          ],
        ),
      ],
      facts,
    );
    assert.equal(p.assigneeId, 'a1');
    assert.equal(p.projectId, null);
    assert.deepEqual(p.accept, { stateId: null });
    assert.deepEqual(
      p.conflicts.map((c) => [c.field, c.kept, c.skipped]),
      [
        ['assignee', 'a1', 'a2'],
        ['project', null, 'p1'],
        ['status', null, 's1'],
      ],
    );
  });

  it('ends the walk at a route, after the routing rule', () => {
    const r1 = rule(
      [],
      [
        { type: 'route', teamId: 't1' },
        { type: 'addLabels', names: ['A'] },
      ],
    );
    const r2 = rule([], [{ type: 'addLabels', names: ['B'] }]);
    const p = plan([r1, r2], facts);
    assert.deepEqual(p.route, { teamId: 't1', ruleId: r1.id });
    assert.deepEqual(p.addLabels, ['A']);
    assert.deepEqual(p.matched, [r1.id]);
  });

  it("keeps an earlier rule's accept and lists a later route as a conflict", () => {
    const r1 = rule([], [{ type: 'accept', stateId: 's1' }]);
    const r2 = rule([], [{ type: 'route', teamId: 't1' }]);
    const p = plan([r1, r2], facts);
    assert.deepEqual(p.accept, { stateId: 's1' });
    assert.equal(p.route, undefined);
    assert.deepEqual(p.conflicts, [{ ruleId: r2.id, field: 'team', kept: null, skipped: 't1' }]);
    // An accept in the routing rule itself means "accept it there".
    const same = plan([rule([], [{ type: 'route', teamId: 't1' }, { type: 'accept' }])], facts);
    assert.equal(same.route?.teamId, 't1');
    assert.deepEqual(same.accept, { stateId: null });
    assert.deepEqual(same.conflicts, []);
  });

  it('skips rules that do not match or are off', () => {
    const p = plan(
      [
        rule([{ field: 'source', anyOf: ['generic'] }], [{ type: 'priority', value: 1 }]),
        rule([], [{ type: 'priority', value: 2 }], false),
      ],
      facts,
    );
    assert.equal(p.priority, undefined);
    assert.deepEqual(p.matched, []);
  });
});

describe('rule input schemas', () => {
  it('rejects an empty action list, unknown fields and out-of-range priorities', () => {
    const base = { name: 'x', actions: [{ type: 'priority', value: 1 }] };
    assert.ok(createTriageRuleInput.safeParse(base).success);
    assert.ok(!createTriageRuleInput.safeParse({ ...base, actions: [] }).success);
    assert.ok(!triageConditionInput.safeParse({ field: 'team', anyOf: ['x'] }).success);
    assert.ok(!triageConditionInput.safeParse({ field: 'priority', anyOf: [5] }).success);
    assert.ok(!triageActionInput.safeParse({ type: 'priority', value: 7 }).success);
    assert.ok(!triageConditionInput.safeParse({ field: 'source', anyOf: [] }).success);
  });
});
