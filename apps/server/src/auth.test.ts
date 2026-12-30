import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { describe, it } from 'node:test';
import { bearerMatches, clearAttempts, refundAttempt, takeAttempt } from './auth';
import { createSessionToken, hashPassword, verifyPassword, verifySessionToken } from './auth-core';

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

  const who = { uid: 'a-user', v: 3 };

  it('gives back who signed in', () => {
    const token = createSessionToken(SECRET, who, now);
    assert.deepEqual(verifySessionToken(SECRET, token, now + 1000), who);
  });

  it('expires', () => {
    const token = createSessionToken(SECRET, who, now, 60);
    assert.deepEqual(verifySessionToken(SECRET, token, now + 59_000), who);
    assert.equal(verifySessionToken(SECRET, token, now + 61_000), null);
  });

  it('rejects a token signed with a different secret', () => {
    const token = createSessionToken('y'.repeat(48), who, now);
    assert.equal(verifySessionToken(SECRET, token, now), null);
  });

  it('rejects a tampered payload (another account, or a far-future expiry)', () => {
    const [, signature] = createSessionToken(SECRET, who, now, 60).split('.');
    for (const forged of [
      { uid: 'someone-else', v: 3, exp: now / 1000 + 60 },
      { ...who, exp: 9_999_999_999 },
    ]) {
      const payload = Buffer.from(JSON.stringify(forged)).toString('base64url');
      assert.equal(verifySessionToken(SECRET, `${payload}.${signature}`, now), null);
    }
  });

  it('rejects a genuine token from before accounts, which names nobody', () => {
    const payload = Buffer.from(JSON.stringify({ exp: 9_999_999_999 })).toString('base64url');
    const signature = createHmac('sha256', SECRET).update(payload).digest('base64url');
    assert.equal(verifySessionToken(SECRET, `${payload}.${signature}`, now), null);
  });

  it('rejects garbage without throwing', () => {
    for (const bad of [undefined, '', 'abc', '.', 'a.b', 'a.b.c', '{}.{}']) {
      assert.equal(verifySessionToken(SECRET, bad, now), null, String(bad));
    }
  });
});

describe('attempt limit', () => {
  const key = 'test-client';
  const now = Date.now();

  it('allows a few mistakes, then locks out, then recovers', () => {
    clearAttempts(key);
    for (let i = 0; i < 8; i++) assert.equal(takeAttempt(key, 8, now), 0, `attempt ${i + 1}`);
    assert.ok(takeAttempt(key, 8, now) > 0, 'locked after 8');
    assert.equal(takeAttempt(key, 8, now + 16 * 60 * 1000), 0, 'window expires');
  });

  it('gives back one attempt, not the wrong guesses before it', () => {
    clearAttempts(key);
    for (let i = 0; i < 8; i++) takeAttempt(key, 8, now);
    refundAttempt(key);
    assert.equal(takeAttempt(key, 8, now), 0);
    assert.ok(takeAttempt(key, 8, now) > 0);
  });

  it('is per key, and a refund without an attempt is nothing', () => {
    clearAttempts(key);
    for (let i = 0; i < 8; i++) takeAttempt(key, 8, now);
    refundAttempt('someone-else');
    assert.equal(takeAttempt('someone-else', 8, now), 0);
    clearAttempts(key);
    assert.equal(takeAttempt(key, 8, now), 0);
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
