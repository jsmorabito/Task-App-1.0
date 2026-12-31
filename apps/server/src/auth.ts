import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { createSessionToken, SESSION_TTL_SECONDS, verifySessionToken } from './auth-core';
import { authEnabled, env, isProduction } from './env';
import { safeEqual } from './services/oauth-core';
import { FIRST_WORKSPACE } from './services/scope';
import {
  findAccount,
  personIn,
  serverOwner,
  type Account,
  type SessionUser,
} from './services/users';

// Who is making a request. Accounts live in services/users.ts; the session is a signed cookie naming
// the account and its session version, checked against the account on every request, so deactivating
// someone or changing a password takes effect at once.

const SESSION_COOKIE = 'session';

/** The signed-in account, or null. With sign-in off (local development) everyone is the server owner. */
export async function sessionAccount(c: Context): Promise<Account | null> {
  if (!authEnabled) return serverOwner();
  const claims = verifySessionToken(env.SESSION_SECRET!, getCookie(c, SESSION_COOKIE));
  return claims && findAccount(claims.uid, claims.v);
}

/** Which workspace a request means, by its slug; without it, the first one. */
export const WORKSPACE_HEADER = 'x-workspace';

/** One answer for a workspace that doesn't exist and one the person isn't in, so it can't be probed. */
export const NO_WORKSPACE = 'Workspace not found';

/** The account as a person in the workspace the request names; null if they have no access to it. */
export function requestPerson(c: Context, account: Account): Promise<SessionUser | null> {
  const slug = c.req.header(WORKSPACE_HEADER);
  return personIn(account.id, slug === undefined ? FIRST_WORKSPACE : { slug });
}

/**
 * How a request got in and who it acts for. `auth`: a browser session, or the API token, which acts for
 * the server owner. `person`: who that is in the workspace the request names, checked every time; null
 * when they have no access to it (or `auth` is null).
 */
export type RequestAuth = {
  auth: 'session' | 'token' | null;
  /** Whoever is signed in, whichever workspace they mean; null for the API token. */
  account: Account | null;
  person: SessionUser | null;
};

export async function requestAuth(c: Context): Promise<RequestAuth> {
  const account = await sessionAccount(c);
  if (account) return { auth: 'session', account, person: await requestPerson(c, account) };
  if (!hasApiToken(c)) return { auth: null, account: null, person: null };
  return { auth: 'token', account: null, person: await requestPerson(c, await serverOwner()) };
}

export function startSession(c: Context, user: { id: string; sessionVersion: number }) {
  const token = createSessionToken(env.SESSION_SECRET!, { uid: user.id, v: user.sessionVersion });
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'Lax',
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  });
}

export const endSession = (c: Context) =>
  void deleteCookie(c, SESSION_COOKIE, { path: '/', secure: isProduction });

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
export const hasApiToken = (c: Context) =>
  bearerMatches(c.req.header('authorization'), env.API_TOKEN);

// ── brute-force protection ──────────────────────────────────────────────────────

/** Wrong guesses allowed per window from one address, or at one person's own password prompt. */
const MAX_FAILURES = 8;
/**
 * Wrong guesses allowed at one account from all addresses together. Higher than one address gets, so
 * a single stranger can't lock someone out of signing in.
 */
export const MAX_ACCOUNT_FAILURES = 40;
const WINDOW_MS = 15 * 60 * 1000;
const attempts = new Map<string, { count: number; resetAt: number }>();

/**
 * Keyed by the last X-Forwarded-For hop — the one our own proxy appended, which a client can't
 * forge. If several proxies sit in front, everyone shares a key, which degrades to a global
 * limit: at worst a lockout affects everyone for a few minutes.
 */
export const clientKey = (c: Context) =>
  c.req.header('x-forwarded-for')?.split(',').at(-1)?.trim() || 'local';

/**
 * Takes one attempt: 0 when the caller may try, else the seconds until they may. It is counted before
 * the password is checked (scrypt is slow, and guesses sent together would all see a low count), so an
 * attempt that turns out not to be a wrong guess must be given back with `refundAttempt`.
 */
export function takeAttempt(key: string, max = MAX_FAILURES, now = Date.now()): number {
  const entry = attempts.get(key);
  if (!entry || entry.resetAt <= now) {
    attempts.set(key, { count: 1, resetAt: now + WINDOW_MS });
    if (attempts.size > 1000)
      for (const [k, v] of attempts) if (v.resetAt <= now) attempts.delete(k);
    return 0;
  }
  if (entry.count >= max) return Math.ceil((entry.resetAt - now) / 1000);
  entry.count++;
  return 0;
}

/** Gives one attempt back; earlier wrong guesses still count. */
export function refundAttempt(key: string) {
  const entry = attempts.get(key);
  if (entry && entry.count > 0) entry.count--;
}

/** Forgets every wrong guess: only for a key that belongs to the account that just proved itself. */
export const clearAttempts = (key: string) => void attempts.delete(key);
