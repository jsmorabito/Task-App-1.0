import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isListLine, outdentAmount } from './listIndent';

describe('isListLine', () => {
  it('recognizes bullet, ordered, and task lines', () => {
    assert.equal(isListLine('- item'), true);
    assert.equal(isListLine('1. item'), true);
    assert.equal(isListLine('- [ ] item'), true);
  });

  it('rejects a plain paragraph', () => {
    assert.equal(isListLine('just some text'), false);
  });
});

describe('outdentAmount', () => {
  it('is 0 for a non-list line', () => {
    assert.equal(outdentAmount('just some text'), 0);
  });

  it('is 0 for a list line with no indentation', () => {
    assert.equal(outdentAmount('- item'), 0);
  });

  it('removes up to one indent unit', () => {
    assert.equal(outdentAmount('    - item'), 4);
  });

  it('caps at the line’s own indentation', () => {
    assert.equal(outdentAmount('  - item'), 2);
  });
});
