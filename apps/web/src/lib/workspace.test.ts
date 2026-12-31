import assert from 'node:assert/strict';
import { test } from 'node:test';

test('a page left for another workspace reloads when Back restores it', async () => {
  const calls: string[] = [];
  const target = new EventTarget();
  Object.assign(globalThis, {
    window: Object.assign(target, {
      location: {
        pathname: '/w/main/week',
        origin: 'http://localhost',
        assign: (url: string) => calls.push(`assign ${url}`),
        replace: (url: string) => calls.push(`replace ${url}`),
        reload: () => calls.push('reload'),
      },
    }),
  });
  const { openWorkspace } = await import('./workspace');
  const shown = (persisted: boolean) =>
    target.dispatchEvent(Object.assign(new Event('pageshow'), { persisted }));

  openWorkspace('acme');
  assert.deepEqual(calls, ['assign /w/acme/']);
  shown(false);
  assert.equal(calls.length, 1);
  shown(true);
  assert.equal(calls.at(-1), 'reload');
});
