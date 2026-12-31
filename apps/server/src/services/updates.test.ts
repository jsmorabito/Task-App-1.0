import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { currentVersion, getUpdates, newerReleases } from './updates';

const release = (tag: string, more = {}) => ({
  tag_name: tag,
  html_url: `https://github.com/x/y/releases/tag/${tag}`,
  body: `notes of ${tag}`,
  draft: false,
  prerelease: false,
  ...more,
});

test('newerReleases: only newer ones, by number, newest first', () => {
  const answer = ['v0.2.0', 'v0.10.0', 'v0.9.1', 'v0.1.9', 'v1.0.0'].map((t) => release(t));
  assert.deepEqual(
    newerReleases(answer, '0.2.0').map((r) => r.version),
    ['1.0.0', '0.10.0', '0.9.1'],
  );
  assert.deepEqual(newerReleases(answer, '1.0.0'), []);
});

test('newerReleases: skips drafts, previews and other tags, and allows no notes', () => {
  const answer = [
    release('v2.0.0', { draft: true }),
    release('v2.0.0', { prerelease: true }),
    release('v2.0.0-beta'),
    release('nightly'),
    release('v1.1.0', { body: null }),
  ];
  assert.deepEqual(
    newerReleases(answer, '1.0.0').map((r) => [r.version, r.notes]),
    [['1.1.0', '']],
  );
});

test('newerReleases: an answer that is not a list of releases throws', () => {
  assert.throws(() => newerReleases({ message: 'rate limited' }, '1.0.0'));
  assert.throws(() => newerReleases([release('v2.0.0', { html_url: 'javascript:1' })], '1.0.0'));
});

test('getUpdates: a failure is not an error, is retried after an hour, and success is kept a day', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  t.mock.method(console, 'error', () => {});
  let ok = false;
  const calls = t.mock.method(globalThis, 'fetch', async () =>
    ok ? Response.json([release('v999.0.0')]) : new Response('', { status: 403 }),
  ).mock;

  assert.equal((await getUpdates()).status, 'failed');
  await getUpdates();
  assert.equal(calls.callCount(), 1);

  ok = true;
  t.mock.timers.tick(3_600_000);
  const [a, b] = await Promise.all([getUpdates(), getUpdates()]);
  assert.equal(a.status, 'outdated');
  assert.equal(b.newer[0]!.version, '999.0.0');
  assert.equal(calls.callCount(), 2);

  t.mock.timers.tick(23 * 3_600_000);
  await getUpdates();
  assert.equal(calls.callCount(), 2);
  t.mock.timers.tick(3_600_000);
  await getUpdates();
  assert.equal(calls.callCount(), 3);
});

test('the changelog describes the version in package.json', () => {
  const changelog = readFileSync(new URL('../../../../CHANGELOG.md', import.meta.url), 'utf8');
  assert.match(changelog, new RegExp(`^## ${currentVersion.replaceAll('.', '\\.')} \\(`, 'm'));
});
