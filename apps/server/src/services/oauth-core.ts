import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

// The pure half of the OAuth server (`oauth.ts`): token generation, hashing, PKCE and the
// redirect-URI rule. Unit-tested in oauth-core.test.ts.

/** The only scope: full access to the tasks, the same as the bearer API_TOKEN. */
export const OAUTH_SCOPE = 'tasks';

/** Opaque, URL-safe random string for client ids, codes and tokens. */
export const generateToken = (bytes = 32) => randomBytes(bytes).toString('base64url');

/** Codes and tokens are stored as this hash, never in the clear. */
export const hashToken = (token: string) => createHash('sha256').update(token).digest('base64url');

/** RFC 7636 S256: `code_challenge` must be base64url(sha256(code_verifier)). */
export function verifyPkce(codeVerifier: unknown, codeChallenge: string): boolean {
  // RFC 7636 §4.1: 43–128 characters from the unreserved set.
  if (typeof codeVerifier !== 'string' || !/^[A-Za-z0-9\-._~]{43,128}$/.test(codeVerifier)) {
    return false;
  }
  const computed = Buffer.from(createHash('sha256').update(codeVerifier).digest('base64url'));
  const expected = Buffer.from(codeChallenge);
  return computed.length === expected.length && timingSafeEqual(computed, expected);
}

/**
 * https:// anywhere, or http:// on loopback (Claude Code and other local clients listen on a
 * localhost port for the callback). No fragments, per RFC 6749 §3.1.2.
 */
export function isValidRedirectUri(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 2000) return false;
  try {
    const url = new URL(value);
    if (url.hash) return false;
    if (url.protocol === 'https:') return true;
    return url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  } catch {
    return false;
  }
}

/**
 * The workspace named by the address a client is connecting to (RFC 8707 `resource`): `acme` for
 * `https://…/mcp/acme`, null for the plain `/mcp`. The host isn't checked: a proxy may have changed it,
 * and the token only works here.
 */
export function workspaceOfResource(resource: string | undefined): string | null {
  if (!resource || !URL.canParse(resource)) return null;
  return new URL(resource).pathname.match(/^\/mcp\/([^/]+)\/?$/)?.[1] ?? null;
}

/** Equal timing-safe comparison for secrets of any length. */
export function safeEqual(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a).digest();
  const hb = createHash('sha256').update(b).digest();
  return timingSafeEqual(ha, hb);
}
