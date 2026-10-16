import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { eligibleParents, foldTeams } from './teamTree';

const t = (id: string, parentId: string | null, depth: number) => ({ id, parentId, depth });

// In `team.list` order: l1 > l2 > l3 > l4, and eng > web.
const teams = [
  t('l1', null, 0),
  t('l2', 'l1', 1),
  t('l3', 'l2', 2),
  t('l4', 'l3', 3),
  t('eng', null, 0),
  t('web', 'eng', 1),
];
const ids = (list: { id: string }[]) => list.map((x) => x.id);

describe('eligibleParents', () => {
  it('offers any team up to level 4 for a new team', () => {
    assert.deepEqual(ids(eligibleParents(teams)), ['l1', 'l2', 'l3', 'l4', 'eng', 'web']);
    assert.deepEqual(ids(eligibleParents([...teams, t('l5', 'l4', 4)])).includes('l5'), false);
  });

  it('excludes the team itself and its sub-teams', () => {
    assert.deepEqual(ids(eligibleParents(teams, 'l2')), ['l1', 'eng', 'web']);
  });

  it('counts the moved subtree toward the five-level cap', () => {
    // eng > web is two levels: it fits under l3 (3 + 2 = 5), not under l4.
    assert.deepEqual(ids(eligibleParents(teams, 'eng')), ['l1', 'l2', 'l3']);
  });
});

describe('foldTeams', () => {
  const rows = (folded: string[]) =>
    foldTeams(teams, new Set(folded)).map((r) => `${r.team.id}${r.hasChildren ? '+' : ''}`);

  it('marks teams with sub-teams', () => {
    assert.deepEqual(rows([]), ['l1+', 'l2+', 'l3+', 'l4', 'eng+', 'web']);
  });

  it("hides a folded team's whole subtree, not its siblings", () => {
    assert.deepEqual(rows(['l2']), ['l1+', 'l2+', 'eng+', 'web']);
    assert.deepEqual(rows(['l1', 'l3']), ['l1+', 'eng+', 'web']);
    assert.deepEqual(rows(['eng']), ['l1+', 'l2+', 'l3+', 'l4', 'eng+']);
  });

  it('marks the folded row that hides the current team', () => {
    const holding = (folded: string[], current: string) =>
      foldTeams(teams, new Set(folded), current)
        .filter((r) => r.holdsCurrent)
        .map((r) => r.team.id);
    assert.deepEqual(holding(['l1', 'l3'], 'l4'), ['l1']);
    assert.deepEqual(holding(['l2'], 'l2'), []);
    assert.deepEqual(holding([], 'l4'), []);
  });
});
