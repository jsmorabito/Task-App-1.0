import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fitResult, stableInstructions, trimRecord, turnInstructions } from './agent-prompt';

const base = {
  today: '2026-11-27',
  ownerName: 'John',
  teams: [
    { key: 'TSK', name: 'Tasks', depth: 0 },
    { key: 'WEB', name: 'Web', depth: 1 },
  ],
};

test('turnInstructions: date, owner and team tree; page context only when given', () => {
  const plain = turnInstructions(base);
  assert.match(plain, /Today is 2026-11-27/);
  assert.match(plain, /John/);
  assert.match(plain, /- TSK: Tasks\n {2}- WEB: Web/);
  assert.doesNotMatch(plain, /looking at/);

  const withPage = turnInstructions({
    ...base,
    page: { kind: 'issue', record: { identifier: 'TSK-12', title: 'Fix it', history: [1, 2] } },
  });
  assert.match(withPage, /looking at this issue; "this issue" means it/);
  assert.match(withPage, /TSK-12/);
  assert.doesNotMatch(withPage, /history/, 'activity history is dropped');
});

test('stable instructions do not change per turn (cacheable) and forbid deleting', () => {
  assert.equal(stableInstructions(), stableInstructions());
  assert.match(stableInstructions(), /cannot delete/);
  assert.doesNotMatch(stableInstructions(), /2026/);
});

test('trimRecord and fitResult cut long content and say so', () => {
  const long = { description: 'x'.repeat(500) };
  const cut = trimRecord(long, 100);
  assert.ok(cut.startsWith('{"description":"xxx'));
  assert.match(cut, /\(cut: \d+ more characters\)$/);
  assert.equal(trimRecord({ a: 1 }, 100), '{"a":1}');

  const small = { identifier: 'TSK-1' };
  assert.equal(fitResult(small), small);
  const big = fitResult(
    Array.from({ length: 100 }, (_, i) => ({ i })),
    50,
  ) as {
    truncated: boolean;
    preview: string;
  };
  assert.equal(big.truncated, true);
  assert.equal(big.preview.length, 50);
  assert.equal(fitResult(undefined), undefined);
});
