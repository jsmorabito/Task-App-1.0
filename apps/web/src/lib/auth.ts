import { useQuery, type QueryClient } from '@tanstack/react-query';
import { nowUsing } from './lastPerson';
import { workspaceHeaders, workspaceSlug } from './workspace';

// Talks to the server's /auth endpoints. The session itself is an HttpOnly cookie the browser
// manages — JavaScript here never sees a token or the password after sending it.

export type SessionUser = {
  id: string;
  name: string;
  email: string | null;
  role: 'owner' | 'admin' | 'member';
  /** Runs the server; not a role in any workspace. */
  isServerOwner: boolean;
};
export type MyWorkspace = {
  slug: string;
  name: string;
  /** Its picture, a `data:` URL; null = its first letter. */
  image: string | null;
  role: SessionUser['role'];
};
export type SessionInfo = {
  authEnabled: boolean;
  authenticated: boolean;
  /** The owner is the only account and has no email yet: ask for the password alone. */
  passwordOnly: boolean;
  /** The account's email; null when signed out, or for an owner who hasn't set one. */
  email: string | null;
  /** Who they are in this tab's workspace; null when they aren't in it. */
  user: SessionUser | null;
  /** Every workspace they are in, the oldest membership first. */
  workspaces: MyWorkspace[];
};

/** The server's answer for a workspace that doesn't exist or that they aren't in (its auth.ts). */
export const NO_WORKSPACE = 'Workspace not found';

/** React Query key for "who am I". `showLogin()` flips it to the login screen. */
export const SESSION_KEY = ['auth', 'session'] as const;

const JSON_HEADERS = { 'content-type': 'application/json' };

export async function fetchSession(): Promise<SessionInfo> {
  const res = await fetch('/auth/session', {
    credentials: 'same-origin',
    headers: workspaceHeaders(),
  });
  const isJson = res.headers.get('content-type')?.includes('application/json');
  if (!res.ok || !isJson) throw new Error(`Couldn't reach the server (HTTP ${res.status}).`);
  const session = (await res.json()) as SessionInfo;
  if (session.user) nowUsing(session.user);
  return session;
}

export class LoginError extends Error {
  constructor(
    message: string,
    readonly retryAfterSeconds?: number,
    /** Joining: the name they'd have there is taken, or they have none yet. */
    readonly needsName = false,
  ) {
    super(message);
  }
}

async function post<T = unknown>(path: string, input: unknown): Promise<T> {
  const res = await fetch(path, {
    method: 'POST',
    headers: JSON_HEADERS,
    credentials: 'same-origin',
    body: JSON.stringify(input),
  });
  const body = (await res.json().catch(() => ({}))) as {
    error?: string;
    retryAfter?: number;
    needsName?: boolean;
  };
  if (!res.ok) {
    throw new LoginError(body.error ?? 'Something went wrong', body.retryAfter, body.needsName);
  }
  return body as T;
}

export const login = (input: { email?: string; password: string }) => post('/auth/login', input);

export const changePassword = (input: { current: string; password: string }) =>
  post('/auth/password', input);
export const changeEmail = (input: { current: string; email: string }) =>
  post('/auth/email', input);

/** An invite or reset link (JoinPage). The token only ever travels in a request body. */
export const describeLink = (token: string) =>
  post<{
    kind: 'invite' | 'reset';
    email: string;
    /** An invite's workspace, by name. */
    workspace: string | null;
    /** The email has an account already, so the invite is accepted with that one. */
    hasAccount: boolean;
    /** Whether this browser is signed in as that person, as someone else, or not at all. */
    signedIn: 'same' | 'other' | null;
  }>('/auth/link', { token });
/** With an account: its password unless signed in, and a name only if theirs is taken there. */
export const joinWorkspace = (input: { token: string; name?: string; password?: string }) =>
  post<{ workspace: string }>('/auth/join', input);
export const resetPassword = (input: { token: string; password: string }) =>
  post('/auth/reset', input);

/** What to show under a form: a lockout says how long. */
export function authErrorText(error: Error): string {
  if (error instanceof LoginError && error.retryAfterSeconds) {
    const minutes = Math.max(1, Math.ceil(error.retryAfterSeconds / 60));
    return `Too many attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`;
  }
  return error.message;
}

export async function logout(): Promise<void> {
  await fetch('/auth/logout', {
    method: 'POST',
    headers: JSON_HEADERS,
    credentials: 'same-origin',
    body: '{}',
  });
}

/** Drops everything cached except the session query, which AuthGate is watching (so never `clear()`). */
const dropData = (client: QueryClient) =>
  client.removeQueries({ predicate: (query) => query.queryKey[0] !== SESSION_KEY[0] });

/** The session ended (sign-out, expiry, access removed): the login screen, asking for what it needs. */
export function showLogin(client: QueryClient) {
  client.setQueryData<SessionInfo>(SESSION_KEY, (old) => ({
    authEnabled: true,
    authenticated: false,
    // The server knows better; it is asked again below.
    passwordOnly: !!old?.authenticated && old.email === null,
    email: null,
    user: null,
    workspaces: [],
  }));
  void client.invalidateQueries({ queryKey: SESSION_KEY });
}

export function signedOut(client: QueryClient) {
  dropData(client);
  showLogin(client);
}

/** After signing in or joining: nothing cached for whoever used this browser before may show. */
export async function signedIn(client: QueryClient) {
  dropData(client);
  await client.fetchQuery({ queryKey: SESSION_KEY, queryFn: fetchSession, staleTime: 0 });
}

const sessionQuery = { queryKey: SESSION_KEY, queryFn: fetchSession, staleTime: Infinity };

export const useSession = () => useQuery(sessionQuery).data;

/**
 * What the signed-in person may do in this workspace; the server enforces it, this only hides what it
 * would refuse. `isServerOwner`: runs the server, for its own settings and the API token.
 */
export function useRole() {
  const user = useSession()?.user;
  return {
    isAdmin: user?.role === 'owner' || user?.role === 'admin',
    isServerOwner: !!user?.isServerOwner,
  };
}

/** The workspace this tab shows, and every one the person can switch to. */
export function useWorkspaces() {
  const all = useSession()?.workspaces ?? [];
  return { all, current: all.find((w) => w.slug === workspaceSlug) };
}
