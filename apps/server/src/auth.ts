import { createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import type { Context } from 'hono';
import { getCookie } from 'hono/cookie';
import { authEnabled, env } from './env';
import { safeEqual } from './services/oauth-core';

// Single-owner authentication: one password (stored only as a scrypt hash) and a signed,
// stateless session cookie. No user table, no third-party service. If this ever needs more than
// one person, swap the two functions at the bottom for a real auth library — nothing else knows
// how sessions work.

const KEY_LENGTH = 64;
const SCRYPT = { N: 2 ** 15, r: 8, p: 1 } as const;
const SCRYPT_MAX_MEMORY = 64 * 1024 * 1024;

export const SESSION_COOKIE = 'session';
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

/** A token that proves "the owner signed in" until `now + ttl`; nothing is stored server-side. */
export function createSessionToken(secret: string, now = Date.now(), ttl = SESSION_TTL_SECONDS) {
  const payload = b64(Buffer.from(JSON.stringify({ exp: Math.floor(now / 1000) + ttl })));
  return `${payload}.${sign(secret, payload)}`;
}

export function verifySessionToken(secret: string, token: string | undefined, now = Date.now()) {
  if (!token) return false;
  const [payload, signature] = token.split('.');
  if (!payload || !signature) return false;

  const expected = Buffer.from(sign(secret, payload));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return false;

  try {
    const { exp } = JSON.parse(Buffer.from(payload, 'base64url').toString()) as { exp?: unknown };
    return typeof exp === 'number' && exp > Math.floor(now / 1000);
  } catch {
    return false;
  }
}

// ── the two functions the rest of the server uses ───────────────────────────────

/** True when the request carries a valid session, or when login isn't enabled at all. */
export function isAuthenticated(c: Context): boolean {
  if (!authEnabled) return true;
  return verifySessionToken(env.SESSION_SECRET!, getCookie(c, SESSION_COOKIE));
}

/** Whether an `Authorization` header carries `Bearer <token>` for exactly this token. */
export function bearerMatches(header: string | undefined, token: string | undefined): boolean {
  if (!token || !header) return false;
  const [scheme, given] = header.split(' ');
  return scheme?.toLowerCase() === 'bearer' && !!given && safeEqual(given, token);
}

/**
 * True when the request carries `Authorization: Bearer <API_TOKEN>`: the way another app (the Obsidian
 * plugin) uses the API without a browser session. Off when API_TOKEN is unset, like /mcp and /webhooks.
 */
export const hasApiToken = (c: Context) => bearerMatches(c.req.header('authorization'), env.API_TOKEN);

export const checkPassword = (password: string) =>
  verifyPassword(password, env.OWNER_PASSWORD_HASH!);
export const newSessionToken = () => createSessionToken(env.SESSION_SECRET!);

// ── brute-force protection ──────────────────────────────────────────────────────

const MAX_FAILURES = 8;
const WINDOW_MS = 15 * 60 * 1000;
const failures = new Map<string, { count: number; resetAt: number }>();

/**
 * Keyed by the last X-Forwarded-For hop — the one our own proxy appended, which a client can't
 * forge. If several proxies sit in front, everyone shares a key, which degrades to a global
 * limit: safe for a single-owner app, at worst it makes a lockout affect the owner too.
 */
export const clientKey = (c: Context) =>
  c.req.header('x-forwarded-for')?.split(',').at(-1)?.trim() || 'local';

/** Seconds until another attempt is allowed, or 0 if the caller may try. */
export function loginRetryAfter(key: string, now = Date.now()): number {
  const entry = failures.get(key);
  if (!entry || entry.resetAt <= now) return 0;
  return entry.count >= MAX_FAILURES ? Math.ceil((entry.resetAt - now) / 1000) : 0;
}

export function recordLoginFailure(key: string, now = Date.now()) {
  const entry = failures.get(key);
  if (!entry || entry.resetAt <= now) failures.set(key, { count: 1, resetAt: now + WINDOW_MS });
  else entry.count++;
  if (failures.size > 1000) for (const [k, v] of failures) if (v.resetAt <= now) failures.delete(k);
}

export const clearLoginFailures = (key: string) => void failures.delete(key);
