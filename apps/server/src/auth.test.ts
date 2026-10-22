import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  bearerMatches,
  clearLoginFailures,
  createSessionToken,
  hashPassword,
  loginRetryAfter,
  recordLoginFailure,
  verifyPassword,
  verifySessionToken,
} from './auth';

const SECRET = 'x'.repeat(48);

describe('passwords', () => {
  it('accepts the right password and rejects others', async () => {
    const stored = await hashPassword('correct horse battery staple');
    assert.equal(await verifyPassword('correct horse battery staple', stored), true);
    assert.equal(await verifyPassword('correct horse battery stapl', stored), false);
    assert.equal(await verifyPassword('', stored), false);
  });

  it('salts every hash, and never stores the password', async () => {
    const a = await hashPassword('same password here');
    const b = await hashPassword('same password here');
    assert.notEqual(a, b);
    assert.ok(!a.includes('same password here'));
    assert.match(a, /^scrypt:\d+:\d+:\d+:[\w-]+:[\w-]+$/);
  });

  it('treats a malformed stored hash as a failed login, not a crash', async () => {
    for (const bad of ['', 'nonsense', 'scrypt:1:2', 'bcrypt:1:2:3:aaa:bbb']) {
      assert.equal(await verifyPassword('anything', bad), false, bad);
    }
  });
});

describe('session tokens', () => {
  const now = Date.UTC(2026, 8, 19);

  it('verifies a fresh token', () => {
    assert.equal(verifySessionToken(SECRET, createSessionToken(SECRET, now), now + 1000), true);
  });

  it('expires', () => {
    const token = createSessionToken(SECRET, now, 60);
    assert.equal(verifySessionToken(SECRET, token, now + 59_000), true);
    assert.equal(verifySessionToken(SECRET, token, now + 61_000), false);
  });

  it('rejects a token signed with a different secret', () => {
    const token = createSessionToken('y'.repeat(48), now);
    assert.equal(verifySessionToken(SECRET, token, now), false);
  });

  it('rejects a tampered payload (e.g. a forged far-future expiry)', () => {
    const [, signature] = createSessionToken(SECRET, now, 60).split('.');
    const forged = Buffer.from(JSON.stringify({ exp: 9_999_999_999 })).toString('base64url');
    assert.equal(verifySessionToken(SECRET, `${forged}.${signature}`, now), false);
  });

  it('rejects garbage without throwing', () => {
    for (const bad of [undefined, '', 'abc', '.', 'a.b', 'a.b.c', '{}.{}']) {
      assert.equal(verifySessionToken(SECRET, bad, now), false, String(bad));
    }
  });
});

describe('login rate limit', () => {
  const key = 'test-client';
  const now = Date.now();

  it('allows a few mistakes, then locks out, then recovers', () => {
    clearLoginFailures(key);
    for (let i = 0; i < 7; i++) recordLoginFailure(key, now);
    assert.equal(loginRetryAfter(key, now), 0, 'still allowed after 7 failures');
    recordLoginFailure(key, now);
    assert.ok(loginRetryAfter(key, now) > 0, 'locked after 8');
    assert.equal(loginRetryAfter(key, now + 16 * 60 * 1000), 0, 'window expires');
  });

  it('clears on a successful login and is per-client', () => {
    clearLoginFailures(key);
    for (let i = 0; i < 8; i++) recordLoginFailure(key, now);
    assert.equal(loginRetryAfter('someone-else', now), 0);
    clearLoginFailures(key);
    assert.equal(loginRetryAfter(key, now), 0);
  });
});

describe('bearer tokens', () => {
  it('accepts only the exact token', () => {
    assert.equal(bearerMatches('Bearer secret-token', 'secret-token'), true);
    assert.equal(bearerMatches('bearer secret-token', 'secret-token'), true);
    assert.equal(bearerMatches('Bearer secret-toke', 'secret-token'), false);
    assert.equal(bearerMatches('Basic secret-token', 'secret-token'), false);
    assert.equal(bearerMatches('Bearer', 'secret-token'), false);
    assert.equal(bearerMatches(undefined, 'secret-token'), false);
  });

  it('is off when no token is configured', () => {
    assert.equal(bearerMatches('Bearer ', undefined), false);
    assert.equal(bearerMatches('Bearer anything', undefined), false);
  });
});
