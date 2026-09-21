import { Hono } from 'hono';
import { deleteCookie, setCookie } from 'hono/cookie';
import {
  checkPassword,
  clearLoginFailures,
  clientKey,
  isAuthenticated,
  loginRetryAfter,
  newSessionToken,
  recordLoginFailure,
  SESSION_COOKIE,
  SESSION_TTL_SECONDS,
} from '../auth';
import { authEnabled, isProduction } from '../env';

export const authRoutes = new Hono();

// Login/logout only accept JSON. That's not a "simple" content type, so a cross-site form or
// fetch can't send it without a CORS preflight — which we don't grant — closing off login CSRF.
authRoutes.use('/auth/*', async (c, next) => {
  if (c.req.method === 'POST' && !c.req.header('content-type')?.includes('application/json')) {
    return c.json({ error: 'Expected application/json' }, 415);
  }
  return next();
});

/** What the web app asks on load to decide between the login screen and the app. */
authRoutes.get('/auth/session', (c) =>
  c.json({ authEnabled, authenticated: isAuthenticated(c) }, 200, { 'Cache-Control': 'no-store' }),
);

authRoutes.post('/auth/login', async (c) => {
  if (!authEnabled) return c.json({ error: 'Sign-in is not enabled on this server' }, 400);

  const key = clientKey(c);
  const wait = loginRetryAfter(key);
  if (wait > 0) {
    return c.json({ error: 'Too many attempts. Try again later.', retryAfter: wait }, 429, {
      'Retry-After': String(wait),
    });
  }

  const body = (await c.req.json().catch(() => null)) as { password?: unknown } | null;
  const password = typeof body?.password === 'string' ? body.password : '';
  // The length cap keeps a huge body from being fed to scrypt.
  if (!password || password.length > 512 || !(await checkPassword(password))) {
    recordLoginFailure(key);
    return c.json({ error: 'Incorrect password' }, 401);
  }

  clearLoginFailures(key);
  setCookie(c, SESSION_COOKIE, newSessionToken(), {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'Lax',
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  });
  return c.json({ ok: true });
});

authRoutes.post('/auth/logout', (c) => {
  deleteCookie(c, SESSION_COOKIE, { path: '/', secure: isProduction });
  return c.json({ ok: true });
});
