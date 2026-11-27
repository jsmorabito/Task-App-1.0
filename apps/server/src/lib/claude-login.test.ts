import assert from 'node:assert/strict';
import { test } from 'node:test';
import { claudeLogin, parseAuthStatus } from './claude-login';

const now = new Date('2026-11-27T12:00:00Z');

test('parseAuthStatus: signed in, signed out, expired, unreadable', () => {
  assert.deepEqual(
    parseAuthStatus('{"loggedIn":true,"loginExpiresAt":"2026-12-18T15:23:50.077Z"}', now),
    { loggedIn: true, expiresAt: '2026-12-18T15:23:50.077Z' },
  );
  assert.deepEqual(parseAuthStatus('{"loggedIn":false}', now), {
    loggedIn: false,
    expiresAt: null,
  });
  assert.equal(
    parseAuthStatus('{"loggedIn":true,"loginExpiresAt":"2026-11-01T00:00:00Z"}', now)?.loggedIn,
    false,
  );
  assert.equal(parseAuthStatus('not json', now), null);
  assert.equal(parseAuthStatus('{}', now), null);
});

test('claudeLogin: a setup token counts as signed in without asking the CLI', async () => {
  assert.deepEqual(await claudeLogin({ CLAUDE_CODE_OAUTH_TOKEN: 'tok' }), {
    loggedIn: true,
    expiresAt: null,
  });
});
