import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, it } from 'node:test';
import { generateToken, hashToken, isValidRedirectUri, safeEqual, verifyPkce } from './oauth-core';

const challengeFor = (verifier: string) =>
  createHash('sha256').update(verifier).digest('base64url');

describe('verifyPkce', () => {
  // RFC 7636 Appendix B.
  const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
  const challenge = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';

  it('accepts the RFC example', () => assert.equal(verifyPkce(verifier, challenge), true));
  it('rejects a different verifier', () =>
    assert.equal(verifyPkce(verifier.replace('d', 'e'), challenge), false));
  it('rejects a missing or malformed verifier', () => {
    assert.equal(verifyPkce(undefined, challenge), false);
    assert.equal(verifyPkce('', challenge), false);
    const short = 'abc';
    assert.equal(verifyPkce(short, challengeFor(short)), false);
    const bad = 'a'.repeat(42) + '!';
    assert.equal(verifyPkce(bad, challengeFor(bad)), false);
  });
});

describe('isValidRedirectUri', () => {
  it('allows https and loopback http', () => {
    assert.equal(isValidRedirectUri('https://claude.ai/api/mcp/auth_callback'), true);
    assert.equal(isValidRedirectUri('http://localhost:54321/callback'), true);
    assert.equal(isValidRedirectUri('http://127.0.0.1:8080/cb'), true);
  });
  it('rejects other schemes, plain http and fragments', () => {
    assert.equal(isValidRedirectUri('http://evil.example/cb'), false);
    assert.equal(isValidRedirectUri('javascript:alert(1)'), false);
    assert.equal(isValidRedirectUri('https://claude.ai/cb#x'), false);
    assert.equal(isValidRedirectUri('not a url'), false);
    assert.equal(isValidRedirectUri(42), false);
  });
});

describe('tokens', () => {
  it('are random and hashed deterministically', () => {
    const a = generateToken();
    assert.notEqual(a, generateToken());
    assert.equal(hashToken(a), hashToken(a));
    assert.notEqual(hashToken(a), a);
  });
  it('safeEqual compares any lengths', () => {
    assert.equal(safeEqual('abc', 'abc'), true);
    assert.equal(safeEqual('abc', 'abcd'), false);
  });
});
