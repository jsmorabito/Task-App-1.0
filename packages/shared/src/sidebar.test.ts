import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultSidebar, isShown, mergeSidebar, SIDEBAR_ITEM_IDS } from './sidebar';

const show = (entries: { id: string; show: string }[], id: string) =>
  entries.find((e) => e.id === id)?.show;

test('someone new gets a short sidebar, and triage only while something waits', () => {
  const start = mergeSidebar(null, false);
  assert.deepEqual(
    start.filter((e) => e.show === 'always').map((e) => e.id),
    ['inbox', 'my-issues', 'all-issues', 'upcoming', 'projects'],
  );
  assert.equal(show(start, 'triage'), 'badged');
});

test('`everything` shows every page', () => {
  assert.ok(mergeSidebar(null, true).every((e) => e.show === 'always'));
});

test('a saved order and choice win over the defaults', () => {
  const saved = [...defaultSidebar(false)].reverse();
  saved.find((e) => e.id === 'agent')!.show = 'always';
  assert.deepEqual(mergeSidebar(saved, false), saved);
});

test('a page added since comes in after the one it follows, with its default', () => {
  const saved = defaultSidebar(false).filter((e) => e.id !== 'my-issues' && e.id !== 'inbox');
  const merged = mergeSidebar(saved, false);
  assert.deepEqual(merged, defaultSidebar(false));
});

test('unknown and repeated pages are dropped', () => {
  const merged = mergeSidebar(
    [
      { id: 'gone', show: 'always' },
      { id: 'inbox', show: 'never' },
      { id: 'inbox', show: 'always' },
    ],
    false,
  );
  assert.equal(merged.length, SIDEBAR_ITEM_IDS.length);
  assert.equal(show(merged, 'inbox'), 'never');
});

test('"badged" on a page without a count would hide it for good, so it means always', () => {
  assert.equal(
    show(mergeSidebar([{ id: 'projects', show: 'badged' }], false), 'projects'),
    'always',
  );
});

test('isShown', () => {
  assert.ok(isShown('always', 0));
  assert.ok(!isShown('badged', 0));
  assert.ok(isShown('badged', 2));
  assert.ok(!isShown('never', 2));
});
