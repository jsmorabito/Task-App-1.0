import { createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

// The pure half of authentication: password hashing and signed session tokens. No environment, no
// database; auth.ts and services/users.ts build on it.

const KEY_LENGTH = 64;
const SCRYPT = { N: 2 ** 15, r: 8, p: 1 } as const;
const SCRYPT_MAX_MEMORY = 64 * 1024 * 1024;

export const MIN_PASSWORD_LENGTH = 12;
/** Keeps a huge body from being fed to scrypt. */
export const MAX_PASSWORD_LENGTH = 512;

export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30;

const b64 = (buf: Buffer) => buf.toString('base64url');

function derive(password: string, salt: Buffer, params: { N: number; r: number; p: number }) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, KEY_LENGTH, { ...params, maxmem: SCRYPT_MAX_MEMORY }, (err, key) =>
      err ? reject(err) : resolve(key),
    );
  });
}

/** `scrypt:N:r:p:salt:hash` — colons only, so it survives shells, .env files and dashboards. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, SCRYPT);
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, b64(salt), b64(key)].join(':');
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, n, r, p, salt, hash] = stored.split(':');
  if (scheme !== 'scrypt' || !n || !r || !p || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64url');
  const actual = await derive(password, Buffer.from(salt, 'base64url'), {
    N: Number(n),
    r: Number(r),
    p: Number(p),
  });
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

const sign = (secret: string, payload: string) =>
  createHmac('sha256', secret).update(payload).digest('base64url');

/** What a session cookie says: whose it is, and which generation of their sessions it belongs to. */
export type SessionClaims = { uid: string; v: number };

/** A token that proves "this person signed in" until `now + ttl`; nothing is stored server-side. */
export function createSessionToken(
  secret: string,
  { uid, v }: SessionClaims,
  now = Date.now(),
  ttl = SESSION_TTL_SECONDS,
) {
  const payload = b64(Buffer.from(JSON.stringify({ uid, v, exp: Math.floor(now / 1000) + ttl })));
  return `${payload}.${sign(secret, payload)}`;
}

/** The claims of a genuine, unexpired token, else null. The caller still checks them against the account. */
export function verifySessionToken(
  secret: string,
  token: string | undefined,
  now = Date.now(),
): SessionClaims | null {
  if (!token) return null;
  const [payload, signature] = token.split('.');
  if (!payload || !signature) return null;

  const expected = Buffer.from(sign(secret, payload));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;

  try {
    const { uid, v, exp } = JSON.parse(Buffer.from(payload, 'base64url').toString()) as {
      uid?: unknown;
      v?: unknown;
      exp?: unknown;
    };
    // Tokens from before accounts have no `uid`: those browsers sign in once more.
    if (typeof uid !== 'string' || typeof v !== 'number' || typeof exp !== 'number') return null;
    return exp > Math.floor(now / 1000) ? { uid, v } : null;
  } catch {
    return null;
  }
}
