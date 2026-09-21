// Talks to the server's /auth endpoints. The session itself is an HttpOnly cookie the browser
// manages — JavaScript here never sees a token or the password after sending it.

export type SessionInfo = { authEnabled: boolean; authenticated: boolean };

/** React Query key for "who am I". Setting it to unauthenticated shows the login screen. */
export const SESSION_KEY = ['auth', 'session'] as const;

const JSON_HEADERS = { 'content-type': 'application/json' };

export async function fetchSession(): Promise<SessionInfo> {
  const res = await fetch('/auth/session', { credentials: 'same-origin' });
  const isJson = res.headers.get('content-type')?.includes('application/json');
  if (!res.ok || !isJson) throw new Error(`Couldn't reach the server (HTTP ${res.status}).`);
  return res.json();
}

export class LoginError extends Error {
  constructor(
    message: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
  }
}

export async function login(password: string): Promise<void> {
  const res = await fetch('/auth/login', {
    method: 'POST',
    headers: JSON_HEADERS,
    credentials: 'same-origin',
    body: JSON.stringify({ password }),
  });
  if (res.ok) return;
  const body = (await res.json().catch(() => ({}))) as { error?: string; retryAfter?: number };
  throw new LoginError(body.error ?? 'Sign-in failed', body.retryAfter);
}

export async function logout(): Promise<void> {
  await fetch('/auth/logout', {
    method: 'POST',
    headers: JSON_HEADERS,
    credentials: 'same-origin',
    body: '{}',
  });
}
