import { Hono, type Context } from 'hono';
import { z } from 'zod';
import {
  clearAttempts,
  clientKey,
  endSession,
  MAX_ACCOUNT_FAILURES,
  refundAttempt,
  requestPerson,
  sessionAccount,
  startSession,
  takeAttempt,
} from '../auth';
import { authEnabled } from '../env';
import { BadRequestError, ForbiddenError, NameError, NotFoundError } from '../services/errors';
import {
  describeLink,
  joinWithAccount,
  joinWithNewAccount,
  resetPassword,
} from '../services/invites';
import {
  isCurrentPassword,
  passwordOnlySignIn,
  setEmail,
  setPassword,
  signInAccount,
  checkNewPassword,
  verifySignIn,
} from '../services/users';
import { listWorkspacesOf } from '../services/workspaces';
import { db } from '../db';

export const authRoutes = new Hono();

// Everything here that changes something only accepts JSON. That's not a "simple" content type, so a
// cross-site form or fetch can't send it without a CORS preflight — which we don't grant — closing
// off login CSRF.
authRoutes.use('/auth/*', async (c, next) => {
  if (c.req.method === 'POST' && !c.req.header('content-type')?.includes('application/json')) {
    return c.json({ error: 'Expected application/json' }, 415);
  }
  return next();
});

authRoutes.onError((error, c) => {
  if (error instanceof NameError) return c.json({ error: error.message, needsName: true }, 400);
  if (error instanceof BadRequestError) return c.json({ error: error.message }, 400);
  if (error instanceof ForbiddenError) return c.json({ error: error.message }, 403);
  if (error instanceof NotFoundError) return c.json({ error: error.message }, 404);
  throw error;
});

const text = z.string().max(1000);

async function body<T extends z.ZodType>(c: Context, schema: T): Promise<z.output<T>> {
  const parsed = schema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) throw new BadRequestError(z.prettifyError(parsed.error));
  return parsed.data;
}

/** Takes an attempt (see `takeAttempt`): the answer to a client that guessed too often, or null. */
function tooMany(c: Context, key: string, max?: number) {
  const wait = takeAttempt(key, max);
  if (wait === 0) return null;
  return c.json({ error: 'Too many attempts. Try again later.', retryAfter: wait }, 429, {
    'Retry-After': String(wait),
  });
}

/**
 * What the web app asks on load to decide between the login screen and the app. `passwordOnly`: the
 * owner is the only account and has set no email, so the login screen doesn't ask for one. `user`: who
 * they are in the workspace the request names, null if they aren't in it; `workspaces`: all of theirs.
 */
authRoutes.get('/auth/session', async (c) => {
  const account = await sessionAccount(c);
  return c.json(
    {
      authEnabled,
      authenticated: !!account,
      passwordOnly: authEnabled && !account && (await passwordOnlySignIn()),
      email: account?.email ?? null,
      user: account && (await requestPerson(c, account)),
      workspaces: account ? await listWorkspacesOf(account.id) : [],
    },
    200,
    { 'Cache-Control': 'no-store' },
  );
});

/**
 * One guess at an account's password, counted for the address and, once `check` says which
 * (`countFor`, before it checks anything), for the account. Gives what `check` returned (null when the
 * password was wrong), or the answer to someone who guessed too often.
 */
async function guess<T>(
  c: Context,
  check: (countFor: (account: string) => boolean) => Promise<T | null>,
): Promise<{ user?: T | null; response?: Response }> {
  const client = clientKey(c);
  const wait = tooMany(c, client);
  if (wait) return { response: wait };
  let target = '';
  const locked: Response[] = [];
  try {
    const user = await check((account) => {
      target = `account:${account}`;
      const refused = tooMany(c, target, MAX_ACCOUNT_FAILURES);
      if (refused) locked.push(refused);
      return !!refused;
    });
    if (locked[0]) {
      refundAttempt(client);
      return { response: locked[0] };
    }
    if (!user) return { user };
    clearAttempts(target);
    // Only this attempt: clearing the address's count would let someone guess at another account
    // forever by signing in to their own in between.
    refundAttempt(client);
    return { user };
  } catch (error) {
    refundAttempt(client); // nothing was guessed
    throw error;
  }
}

authRoutes.post('/auth/login', async (c) => {
  if (!authEnabled) return c.json({ error: 'Sign-in is not enabled on this server' }, 400);
  const input = await body(c, z.object({ email: text.default(''), password: text }));
  const { user, response } = await guess(c, async (countFor) => {
    const account = await signInAccount(input.email);
    // An unknown email is counted the same way, so being locked out doesn't say who has an account.
    const locked = countFor(account?.id ?? input.email.trim().toLowerCase());
    return locked ? null : verifySignIn(account, input.password);
  });
  if (response) return response;
  if (!user) {
    // One message whichever was wrong: it doesn't say who has an account.
    const error = (await passwordOnlySignIn())
      ? 'Incorrect password'
      : 'Incorrect email or password';
    return c.json({ error }, 401);
  }
  startSession(c, user);
  return c.json({ ok: true });
});

authRoutes.post('/auth/logout', (c) => {
  endSession(c);
  return c.json({ ok: true });
});

// ── one's own sign-in: asks for the current password again ──────────────────────

/** The signed-in account once they've given their current password, else the response to send. */
async function confirmed(c: Context, current: string) {
  if (!authEnabled) throw new BadRequestError('Sign-in is not enabled on this server');
  const user = await sessionAccount(c);
  if (!user) return { response: c.json({ error: 'Sign-in required' }, 401) };
  const key = `confirm:${user.id}`;
  const wait = tooMany(c, key);
  if (wait) return { response: wait };
  if (!(await isCurrentPassword(user.id, current))) {
    return { response: c.json({ error: 'Your current password is incorrect' }, 400) };
  }
  clearAttempts(key);
  return { user };
}

/** Ends every other session; this browser gets a new one. */
authRoutes.post('/auth/password', async (c) => {
  const input = await body(c, z.object({ current: text, password: text }));
  checkNewPassword(input.password);
  const { user, response } = await confirmed(c, input.current);
  if (!user) return response;
  startSession(c, await setPassword(db, user.id, input.password));
  return c.json({ ok: true });
});

authRoutes.post('/auth/email', async (c) => {
  const input = await body(c, z.object({ current: text, email: z.email().max(254) }));
  const { user, response } = await confirmed(c, input.current);
  if (!user) return response;
  await setEmail(user.id, input.email);
  return c.json({ ok: true });
});

// ── invite and reset links ──────────────────────────────────────────────────────
// The token is in the link's fragment and travels in a body, so it is never in a URL we would log.

/** Runs a link request, counting bad tokens like bad passwords (apart from them). */
async function withLink(c: Context, run: () => Promise<Response>) {
  if (!authEnabled) throw new BadRequestError('Sign-in is not enabled on this server');
  const key = `link:${clientKey(c)}`;
  const wait = tooMany(c, key);
  if (wait) return wait;
  try {
    const response = await run();
    refundAttempt(key);
    return response;
  } catch (error) {
    if (!(error instanceof NotFoundError)) refundAttempt(key);
    throw error;
  }
}

/** Who is signed in here, compared with whom an invite is for. */
async function describeFor(c: Context, token: string) {
  const link = await describeLink(token);
  const account = await sessionAccount(c);
  const signedIn = !account ? null : account.id === link.accountId ? 'same' : 'other';
  return { link, signedIn } as const;
}

authRoutes.post('/auth/link', (c) =>
  withLink(c, async () => {
    const { token } = await body(c, z.object({ token: text }));
    const { link, signedIn } = await describeFor(c, token);
    const { kind, email, workspace, accountId } = link;
    return c.json({ kind, email, workspace, hasAccount: accountId !== null, signedIn });
  }),
);

/**
 * Accepts an invite: with a new account (a name and password), or with the one its email has, by being
 * signed in as that person or giving its password. `needsName`: theirs is taken in this workspace.
 */
authRoutes.post('/auth/join', (c) =>
  withLink(c, async () => {
    const input = await body(
      c,
      z.object({ token: text, name: text.optional(), password: text.default('') }),
    );
    const { link, signedIn } = await describeFor(c, input.token);
    if (link.kind !== 'invite') throw new NotFoundError('This link is not an invite');
    if (signedIn === 'other') {
      throw new ForbiddenError(`This invite is for ${link.email}. Sign out first to use it.`);
    }
    const { token, name, password } = input;
    const { accountId } = link;
    if (!accountId) {
      startSession(c, await joinWithNewAccount({ token, name: name ?? '', password }));
      return c.json({ ok: true, workspace: link.slug });
    }
    if (signedIn !== 'same') {
      // They may have no workspace left, so signing in first isn't always possible.
      const { user, response } = await guess(c, async (countFor) =>
        countFor(accountId) ? null : (await isCurrentPassword(accountId, password)) || null,
      );
      if (response) return response;
      if (!user) return c.json({ error: 'Incorrect password' }, 401);
    }
    const account = await joinWithAccount({ token, name, userId: accountId });
    if (signedIn !== 'same') startSession(c, account);
    return c.json({ ok: true, workspace: link.slug });
  }),
);

authRoutes.post('/auth/reset', (c) =>
  withLink(c, async () => {
    startSession(c, await resetPassword(await body(c, z.object({ token: text, password: text }))));
    return c.json({ ok: true });
  }),
);
