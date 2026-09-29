import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { continueList } from './listContinuation';

describe('continueList', () => {
  it('returns null for a non-list line', () => {
    assert.equal(continueList('just some text', 5), null);
  });

  it('returns null when the cursor is before the marker', () => {
    assert.equal(continueList('- item', 0), null);
  });

  it('continues a bullet list with the same marker', () => {
    assert.deepEqual(continueList('- item', 6), { insert: '\n- ' });
  });

  it('preserves indentation and bullet character', () => {
    assert.deepEqual(continueList('  * item', 8), { insert: '\n  * ' });
  });

  it('increments an ordered list marker', () => {
    assert.deepEqual(continueList('1. item', 7), { insert: '\n2. ' });
  });

  it('increments past double digits', () => {
    assert.deepEqual(continueList('9. item', 7), { insert: '\n10. ' });
  });

  it('adds a fresh unchecked task marker after a task item', () => {
    assert.deepEqual(continueList('- [x] done', 10), { insert: '\n- [ ] ' });
  });

  it('exits the list on an empty bullet item', () => {
    assert.deepEqual(continueList('- ', 2), { deleteMarker: true });
  });

  it('exits the list on an empty ordered item', () => {
    assert.deepEqual(continueList('3. ', 3), { deleteMarker: true });
  });

  it('exits the list on an empty task item', () => {
    assert.deepEqual(continueList('- [ ] ', 6), { deleteMarker: true });
  });

  it('does not exit when there is trailing text after the marker', () => {
    assert.deepEqual(continueList('- x', 3), { insert: '\n- ' });
  });
});
