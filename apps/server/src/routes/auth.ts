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
import { BadRequestError, ForbiddenError, NotFoundError } from '../services/errors';
import { describeLink, join, resetPassword } from '../services/invites';
import {
  isCurrentPassword,
  passwordOnlySignIn,
  setEmail,
  setPassword,
  signInAccount,
  checkNewPassword,
  verifySignIn,
} from '../services/users';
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
 * owner is the only account and has set no email, so the login screen doesn't ask for one.
 */
authRoutes.get('/auth/session', async (c) => {
  const account = await sessionAccount(c);
  return c.json(
    {
      authEnabled,
      authenticated: !!account,
      passwordOnly: authEnabled && !account && (await passwordOnlySignIn()),
      user: account && (await requestPerson(c, account)),
    },
    200,
    { 'Cache-Control': 'no-store' },
  );
});

authRoutes.post('/auth/login', async (c) => {
  if (!authEnabled) return c.json({ error: 'Sign-in is not enabled on this server' }, 400);
  const input = await body(c, z.object({ email: text.default(''), password: text }));
  const client = clientKey(c);
  const wait = tooMany(c, client);
  if (wait) return wait;

  let user;
  try {
    const account = await signInAccount(input.email);
    // An unknown email is counted the same way, so being locked out doesn't say who has an account.
    const target = `account:${account?.id ?? input.email.trim().toLowerCase()}`;
    const locked = tooMany(c, target, MAX_ACCOUNT_FAILURES);
    if (locked) {
      refundAttempt(client);
      return locked;
    }
    user = await verifySignIn(account, input.password);
    if (user) clearAttempts(target);
  } catch (error) {
    refundAttempt(client); // nothing was guessed
    throw error;
  }
  if (!user) {
    // One message whichever was wrong: it doesn't say who has an account.
    const error = (await passwordOnlySignIn())
      ? 'Incorrect password'
      : 'Incorrect email or password';
    return c.json({ error }, 401);
  }
  // Only this attempt: clearing the address's count would let someone guess at another account
  // forever by signing in to their own in between.
  refundAttempt(client);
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

authRoutes.post('/auth/link', (c) =>
  withLink(c, async () => {
    const { token } = await body(c, z.object({ token: text }));
    return c.json(await describeLink(token));
  }),
);

authRoutes.post('/auth/join', (c) =>
  withLink(c, async () => {
    startSession(
      c,
      await join(await body(c, z.object({ token: text, name: text, password: text }))),
    );
    return c.json({ ok: true });
  }),
);

authRoutes.post('/auth/reset', (c) =>
  withLink(c, async () => {
    startSession(c, await resetPassword(await body(c, z.object({ token: text, password: text }))));
    return c.json({ ok: true });
  }),
);
