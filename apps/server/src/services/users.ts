import { and, asc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import {
  hashPassword,
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  verifyPassword,
} from '../auth-core';
import { db, schema, type Executor } from '../db';
import { BadRequestError, ForbiddenError, NotFoundError } from './errors';
import type { PersonScope, Scope } from './scope';
import { inWorkspace } from './scoped';

const { accountLinks, assignees, memberships, users, workspaces } = schema;

/**
 * People's accounts, and which workspaces they are in. An account (`users`) is how someone signs in; a
 * membership is their role in one workspace and whether they have access to it. In a workspace everyone
 * sees and edits everything, and the role only decides who manages people and deletes for good. Each has
 * exactly one owner (the database enforces it), who can't be demoted or deactivated there, so a
 * workspace can't lock everyone out. The server owner is the account OWNER_PASSWORD_HASH controls: they
 * run the server, which is not a role in any workspace. Accounts are never deleted, only deactivated, so
 * names on past work keep resolving.
 */

export type Role = (typeof schema.userRole.enumValues)[number];
/** Someone signed in, as a person in the workspace they are using. */
export type SessionUser = Scope & {
  id: string;
  name: string;
  email: string | null;
  role: Role;
  isServerOwner: boolean;
};
/** Someone signed in, before knowing which workspace they mean. */
export type Account = { id: string; email: string | null; isServerOwner: boolean };

export const isAdmin = (user: { role: Role }) => user.role !== 'member';

const personColumns = {
  workspaceId: memberships.workspaceId,
  id: users.id,
  name: assignees.name,
  email: users.email,
  role: memberships.role,
  isServerOwner: users.isServerOwner,
};

/** People as they are in each workspace: account, membership and name. */
const selectPeople = <T extends Record<string, PgColumn>>(ex: Executor, extra: T) =>
  ex
    .select({ ...personColumns, ...extra })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .innerJoin(
      assignees,
      and(
        eq(assignees.workspaceId, memberships.workspaceId),
        eq(assignees.userId, memberships.userId),
      ),
    );

/** Has access: not removed from the workspace, nor suspended everywhere. */
const hasAccess = and(isNull(memberships.deactivatedAt), isNull(users.suspendedAt));

/** How many workspaces someone hasn't been removed from. Says nothing about being suspended. */
export const activeMemberships = (ex: Executor, userId: string) =>
  ex.$count(memberships, and(eq(memberships.userId, userId), isNull(memberships.deactivatedAt)));

/**
 * The account a session cookie names, unless its sessions were ended since or it has no workspace
 * left. Says nothing about any workspace in particular: that is `personIn`.
 */
export async function findAccount(id: string, version: number): Promise<Account | null> {
  const [row] = await db
    .select({ id: users.id, email: users.email, isServerOwner: users.isServerOwner })
    .from(users)
    .where(and(eq(users.id, id), eq(users.sessionVersion, version), isNull(users.suspendedAt)));
  return row && (await activeMemberships(db, id)) > 0 ? row : null;
}

/** An account as a person in a workspace, or null if it doesn't exist or they have no access to it. */
export async function personIn(
  userId: string,
  workspace: Scope | { slug: string },
  ex: Executor = db,
): Promise<SessionUser | null> {
  const which =
    'slug' in workspace
      ? inArray(
          memberships.workspaceId,
          db
            .select({ id: workspaces.id })
            .from(workspaces)
            .where(eq(workspaces.slug, workspace.slug)),
        )
      : inWorkspace(memberships, workspace);
  const [row] = await selectPeople(ex, {}).where(
    and(eq(memberships.userId, userId), which, hasAccess),
  );
  return row ?? null;
}

/** The account that runs the server: who every request is when sign-in is off, and the API token. */
export async function serverOwner(): Promise<Account> {
  const [row] = await db
    .select({ id: users.id, isServerOwner: users.isServerOwner, email: users.email })
    .from(users)
    .where(eq(users.isServerOwner, true));
  if (!row) throw new Error('The owner account is missing (migration 0032 creates it)');
  return row;
}

/** A workspace, as one person in it. */
export type TheirWorkspace = PersonScope & { slug: string; name: string };

/**
 * The workspace with this address, for what acts for someone from outside the web app (their Claude
 * connection, their calendar feed). Null, with nothing to tell them apart, when there is none and when
 * they have no access to it.
 */
export async function workspaceFor(
  userId: string,
  workspace: Scope | { slug: string },
): Promise<TheirWorkspace | null> {
  const person = await personIn(userId, workspace);
  if (!person) return null;
  const [row] = await db
    .select({ workspaceId: workspaces.id, slug: workspaces.slug, name: workspaces.name })
    .from(workspaces)
    .where(eq(workspaces.id, person.workspaceId));
  return row ? { ...row, userId } : null;
}

/** That, for what acts for the server owner: a webhook, the API token, the Obsidian sync. */
export const serverOwnerWorkspace = async (workspace: Scope | { slug: string }) =>
  workspaceFor((await serverOwner()).id, workspace);

/** The workspace's owner. */
export async function ownerUser(scope: Scope, ex: Executor = db): Promise<SessionUser> {
  const [row] = await selectPeople(ex, {}).where(
    and(inWorkspace(memberships, scope), eq(memberships.role, 'owner')),
  );
  if (!row) throw new Error(`Workspace ${scope.workspaceId} has no owner`);
  return row;
}

/**
 * Copies OWNER_PASSWORD_HASH into the owner's account, at boot. Only a value that wasn't applied
 * before counts: a password changed in the app survives restarts, while a new setting resets it —
 * the way back in after losing the password, needing nothing but the host's settings. It also forgets
 * the owner's email, which nobody ever verified: a mistyped one would otherwise keep them out for good.
 */
export async function applyOwnerPassword(hash: string | undefined) {
  if (!hash) return;
  await db
    .update(users)
    .set({
      email: null,
      passwordHash: hash,
      seedHash: hash,
      sessionVersion: sql`${users.sessionVersion} + 1`,
    })
    .where(and(eq(users.isServerOwner, true), sql`${users.seedHash} is distinct from ${hash}`));
}

/** While the owner is the only account and has no email, the login screen doesn't ask for one. */
export async function passwordOnlySignIn() {
  return (await serverOwner()).email === null && (await db.$count(users)) === 1;
}

// ── signing in ──────────────────────────────────────────────────────────────────

export const byEmail = (email: string) =>
  sql`lower(${users.email}) = ${email.trim().toLowerCase()}`;

let dummy: Promise<string> | undefined;
/** Checked when there is no such account, so the answer takes as long as a wrong password's. */
const dummyHash = () => (dummy ??= hashPassword('no such account'));

/**
 * The account an email signs in to. While the owner has no email (they never set one, or a new
 * OWNER_PASSWORD_HASH cleared it), an address nobody else has means the owner.
 */
export async function signInAccount(email: string) {
  const [match] = await db.select().from(users).where(byEmail(email));
  if (match) return match;
  const [owner] = await db
    .select()
    .from(users)
    .where(and(eq(users.isServerOwner, true), isNull(users.email)));
  return owner ?? null;
}

/** The account if this is its password and it has access, or null — without saying which was wrong. */
export async function verifySignIn(
  user: Awaited<ReturnType<typeof signInAccount>>,
  password: string,
) {
  if (!password || password.length > MAX_PASSWORD_LENGTH) return null;
  const ok = await verifyPassword(password, user?.passwordHash ?? (await dummyHash()));
  if (!ok || !user?.passwordHash || user.suspendedAt) return null;
  return (await activeMemberships(db, user.id)) > 0 ? user : null;
}

export function checkNewPassword(password: string) {
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new BadRequestError(`Use a password of at least ${MIN_PASSWORD_LENGTH} characters`);
  }
  if (password.length > MAX_PASSWORD_LENGTH) throw new BadRequestError('That password is too long');
}

/** Sets a password, ends every session and cancels unused reset links. Returns the account, to start a new session with. */
export async function setPassword(ex: Executor, id: string, password: string) {
  checkNewPassword(password);
  const passwordHash = await hashPassword(password);
  return ex.transaction(async (tx) => {
    const [user] = await tx
      .update(users)
      .set({ passwordHash, sessionVersion: sql`${users.sessionVersion} + 1` })
      .where(eq(users.id, id))
      .returning();
    if (!user) throw new NotFoundError('Account not found');
    await tx
      .delete(accountLinks)
      .where(and(eq(accountLinks.userId, id), isNull(accountLinks.usedAt)));
    return user;
  });
}

/** Whether this is the person's current password; asked again before changing how they sign in. */
export async function isCurrentPassword(id: string, password: string) {
  const [user] = await db.select().from(users).where(eq(users.id, id));
  if (!user?.passwordHash || password.length > MAX_PASSWORD_LENGTH) return false;
  return verifyPassword(password, user.passwordHash);
}

export async function setEmail(id: string, email: string) {
  await assertEmailFree(db, email, id);
  await db.update(users).set({ email: email.trim().toLowerCase() }).where(eq(users.id, id));
}

/** The unique index still decides a race; this is for the message. */
export async function assertEmailFree(ex: Executor, email: string, except?: string) {
  const [taken] = await ex.select({ id: users.id }).from(users).where(byEmail(email));
  if (taken && taken.id !== except) throw new BadRequestError('That email already has an account');
}

/**
 * Locks an account and returns it. Whatever adds or ends a membership, or depends on the ones someone
 * has (a reset), takes this before any other lock, so two of them can't each act on what the other is
 * changing. The error is `manageable`'s: it doesn't say whether the account exists elsewhere.
 */
export async function lockAccount(tx: Executor, id: string) {
  const [account] = await tx.select().from(users).where(eq(users.id, id)).for('update');
  if (!account) throw new NotFoundError('Person not found');
  return account;
}

// ── managing people (admins) ────────────────────────────────────────────────────

/** Everyone in the workspace, the owner first, deactivated people last. */
export async function listPeople(scope: Scope) {
  return selectPeople(db, {
    deactivatedAt: memberships.deactivatedAt,
    suspendedAt: users.suspendedAt,
    createdAt: memberships.createdAt,
  })
    .where(inWorkspace(memberships, scope))
    .orderBy(
      sql`${memberships.deactivatedAt} is not null`,
      sql`${memberships.role} <> 'owner'`,
      asc(sql`lower(${assignees.name})`),
    );
}

const membershipOf = (id: string, scope: Scope) =>
  and(eq(memberships.userId, id), inWorkspace(memberships, scope));

/** Someone in the workspace other than its owner, whom nobody may demote, deactivate or reset. */
export async function manageable(ex: Executor, id: string, scope: Scope) {
  const [member] = await ex.select().from(memberships).where(membershipOf(id, scope)).for('update');
  if (!member) throw new NotFoundError('Person not found');
  if (member.role === 'owner')
    throw new ForbiddenError("The owner's account can't be changed here");
  return member;
}

/**
 * Unused links stop working with the access of whoever made them (the workspace's invites, and resets),
 * or of whoever they are for.
 */
const dropLinks = (ex: Executor, id: string, { workspaceId }: Scope) =>
  ex
    .delete(accountLinks)
    .where(
      and(
        isNull(accountLinks.usedAt),
        or(
          eq(accountLinks.userId, id),
          and(
            eq(accountLinks.createdBy, id),
            or(eq(accountLinks.kind, 'reset'), eq(accountLinks.workspaceId, workspaceId)),
          ),
        ),
      ),
    );

export async function setRole(id: string, role: 'admin' | 'member', scope: Scope) {
  await db.transaction(async (tx) => {
    await manageable(tx, id, scope);
    await tx.update(memberships).set({ role }).where(membershipOf(id, scope));
    if (role === 'member') await dropLinks(tx, id, scope);
  });
}

/**
 * Ends access to the workspace at once: it is refused from the next request on. Their work stays.
 * Someone with no workspace left is signed out everywhere and can't sign in.
 */
export async function deactivate(id: string, by: Scope & { id: string }) {
  if (id === by.id) throw new BadRequestError("You can't deactivate yourself");
  await db.transaction(async (tx) => {
    await lockAccount(tx, id);
    const member = await manageable(tx, id, by);
    if (member.deactivatedAt) return;
    await tx.update(memberships).set({ deactivatedAt: new Date() }).where(membershipOf(id, by));
    if ((await activeMemberships(tx, id)) === 0) {
      await tx
        .update(users)
        .set({ sessionVersion: sql`${users.sessionVersion} + 1` })
        .where(eq(users.id, id));
    }
    await dropLinks(tx, id, by);
  });
}

export async function reactivate(id: string, scope: Scope) {
  await db.transaction(async (tx) => {
    await lockAccount(tx, id);
    await manageable(tx, id, scope);
    await tx.update(memberships).set({ deactivatedAt: null }).where(membershipOf(id, scope));
  });
}
