import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { canonicalRow, groupRelations, kindFor, pairBlocks } from './relations-group';

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';

describe('canonicalRow', () => {
  it('stores "A blocked by B" as B blocks A, the same row as "B blocking A"', () => {
    assert.deepEqual(canonicalRow(A, 'blockedBy', B), {
      issueId: B,
      relatedIssueId: A,
      type: 'blocks',
    });
    assert.deepEqual(canonicalRow(A, 'blockedBy', B), canonicalRow(B, 'blocking', A));
  });

  it('stores related in uuid order, whichever side set it', () => {
    assert.deepEqual(canonicalRow(B, 'related', A), canonicalRow(A, 'related', B));
    assert.equal(canonicalRow(B, 'related', A).issueId, A);
  });

  it('stores a duplicate from the duplicate', () => {
    assert.deepEqual(canonicalRow(A, 'duplicateOf', B), {
      issueId: A,
      relatedIssueId: B,
      type: 'duplicate',
    });
  });
});

describe('kindFor', () => {
  it('reads each row from both sides', () => {
    const blocks = canonicalRow(A, 'blockedBy', B);
    assert.deepEqual(kindFor(A, blocks), { kind: 'blockedBy', other: B });
    assert.deepEqual(kindFor(B, blocks), { kind: 'blocking', other: A });
    const dup = canonicalRow(A, 'duplicateOf', B);
    assert.deepEqual(kindFor(A, dup), { kind: 'duplicateOf', other: B });
    assert.deepEqual(kindFor(B, dup), { kind: 'duplicates', other: A });
    const rel = canonicalRow(B, 'related', A);
    assert.deepEqual(kindFor(A, rel), { kind: 'related', other: B });
    assert.deepEqual(kindFor(B, rel), { kind: 'related', other: A });
  });
});

describe('groupRelations', () => {
  it('groups from the given side, keeping order', () => {
    const C = '00000000-0000-4000-8000-00000000000c';
    const groups = groupRelations(A, [
      { ...canonicalRow(A, 'blockedBy', B), other: 'B' },
      { ...canonicalRow(A, 'blocking', C), other: 'C' },
      { ...canonicalRow(A, 'related', C), other: 'C2' },
      { ...canonicalRow(B, 'duplicateOf', A), other: 'B2' },
    ]);
    assert.deepEqual(groups, {
      blockedBy: ['B'],
      blocking: ['C'],
      related: ['C2'],
      duplicateOf: [],
      duplicates: ['B2'],
    });
  });
});

describe('pairBlocks', () => {
  const C = '00000000-0000-4000-8000-00000000000c';

  it('puts each row on both sides: the blocker is blocking, the blocked is blocked by', () => {
    const open = new Map([A, B, C].map((id) => [id, id]));
    const result = pairBlocks(
      [
        { blocker: A, blocked: B },
        { blocker: C, blocked: B },
      ],
      open,
    );
    assert.deepEqual(result.get(B), { blockedBy: [A, C], blocking: [] });
    assert.deepEqual(result.get(A), { blockedBy: [], blocking: [B] });
    assert.deepEqual(result.get(C), { blockedBy: [], blocking: [B] });
  });

  it('skips a row whose blocker or blocked issue is closed or trashed (not in `open`)', () => {
    const result = pairBlocks(
      [
        { blocker: A, blocked: B },
        { blocker: B, blocked: C },
      ],
      new Map([
        [B, B],
        [C, C],
      ]),
    );
    assert.equal(result.has(A), false);
    assert.deepEqual(result.get(B), { blockedBy: [], blocking: [C] });
    assert.deepEqual(result.get(C), { blockedBy: [B], blocking: [] });
  });
});
