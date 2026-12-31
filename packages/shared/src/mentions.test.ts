import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mentionedPeople, nameMentions, splitMentions } from './mentions';

const SAM = '0b7c9c1e-6a51-4a3e-9d0e-2f6f0c1d2e3f';

test('splitMentions: text and mentions in order, names unescaped', () => {
  assert.deepEqual(splitMentions(`hi [@Sam \\[x\\]](/person/${SAM}), see [TSK-1](/issue/TSK-1)`), [
    { text: 'hi ' },
    { kind: 'person', ref: SAM, label: '@Sam [x]' },
    { text: ', see ' },
    { kind: 'issue', ref: 'TSK-1', label: 'TSK-1' },
  ]);
});

test('splitMentions: leaves other links and images as text', () => {
  const text = '[a](https://x.test/person/1) ![b](/issue/TSK-1) [c](/files/1)';
  assert.deepEqual(splitMentions(text), [{ text }]);
});

test('mentionedPeople: each once, and only real ids', () => {
  const sam = `[@Sam](/person/${SAM})`;
  assert.deepEqual(mentionedPeople(`${sam} ${sam} [@x](/person/x) [TSK-1](/issue/TSK-1)`), [SAM]);
});

test('nameMentions: names without addresses', () => {
  assert.equal(nameMentions(`ask [@Sam](/person/${SAM}) now`), 'ask @Sam now');
});

test('splitMentions: a long text of brackets takes no time', () => {
  for (const text of ['['.repeat(200_000), '\\['.repeat(100_000), '[a'.repeat(100_000)]) {
    const start = performance.now();
    assert.deepEqual(splitMentions(text), [{ text }]);
    assert.ok(performance.now() - start < 1000);
  }
});
