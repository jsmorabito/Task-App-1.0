import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ancestry, nestingError, subtreeIds, treeOrder } from './team-tree';

const t = (id: string, parentId: string | null = null) => ({ id, parentId });

// eng ─┬─ web ── design
//      └─ api
// ops
const teams = [t('eng'), t('ops'), t('web', 'eng'), t('api', 'eng'), t('design', 'web')];

describe('team tree', () => {
  it('lists a team and its ancestors, nearest first', () => {
    assert.deepEqual(
      ancestry(teams, 'design').map((x) => x.id),
      ['design', 'web', 'eng'],
    );
    assert.deepEqual(
      ancestry(teams, 'ops').map((x) => x.id),
      ['ops'],
    );
  });

  it('collects a subtree at any depth', () => {
    assert.deepEqual(subtreeIds(teams, 'eng').toSorted(), ['api', 'design', 'eng', 'web']);
    assert.deepEqual(subtreeIds(teams, 'api'), ['api']);
  });

  it('orders depth-first with depths, keeping sibling order', () => {
    assert.deepEqual(
      treeOrder(teams).map((x) => `${x.depth}:${x.id}`),
      ['0:eng', '1:web', '2:design', '1:api', '0:ops'],
    );
  });

  it('treats a team with a missing parent as top level', () => {
    assert.deepEqual(
      treeOrder([t('a', 'gone'), t('b', 'a')]).map((x) => `${x.depth}:${x.id}`),
      ['0:a', '1:b'],
    );
  });

  it('rejects cycles', () => {
    assert.match(nestingError(teams, 'eng', 'eng') ?? '', /own parent/);
    assert.match(nestingError(teams, 'eng', 'design') ?? '', /own sub-teams/);
    assert.equal(nestingError(teams, 'ops', 'design'), null);
    assert.equal(nestingError(teams, 'design', 'ops'), null);
  });

  it('caps the hierarchy at five levels, counting the moved subtree', () => {
    const chain = [t('l1'), t('l2', 'l1'), t('l3', 'l2'), t('l4', 'l3'), t('l5', 'l4')];
    assert.match(nestingError(chain, undefined, 'l5') ?? '', /5 levels/);
    assert.equal(nestingError(chain, undefined, 'l4'), null);
    // Moving eng (3 levels) under l3 would make 6.
    assert.match(nestingError([...chain, ...teams], 'eng', 'l3') ?? '', /5 levels/);
    assert.equal(nestingError([...chain, ...teams], 'eng', 'l2'), null);
  });

  it('rejects an unknown parent', () => {
    assert.match(nestingError(teams, 'eng', 'nope') ?? '', /Unknown/);
  });
});
