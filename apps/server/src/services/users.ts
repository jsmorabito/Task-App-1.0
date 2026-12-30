import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import {
  hashPassword,
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  verifyPassword,
} from '../auth-core';
import { db, schema, type Executor } from '../db';
import { BadRequestError, ForbiddenError, NotFoundError } from './errors';

const { accountLinks, assignees, users } = schema;

/**
 * People's accounts. One workspace: everyone sees and edits everything, and a role only decides who
 * manages people and deletes for good. There is always exactly one owner (the database enforces it),
 * who can't be demoted or deactivated, so a workspace can't lock everyone out. Accounts are never
 * deleted, only deactivated, so names on past work keep resolving.
 */

export type Role = (typeof schema.userRole.enumValues)[number];
export type SessionUser = { id: string; name: string; email: string | null; role: Role };

export const isAdmin = (user: { role: Role }) => user.role !== 'member';

const sessionColumns = {
  id: users.id,
  name: assignees.name,
  email: users.email,
  role: users.role,
};

/** The active account a session cookie names, unless its sessions were ended since. */
export async function findSessionUser(id: string, version: number): Promise<SessionUser | null> {
  const [row] = await db
    .select(sessionColumns)
    .from(users)
    .innerJoin(assignees, eq(assignees.userId, users.id))
    .where(and(eq(users.id, id), eq(users.sessionVersion, version), isNull(users.deactivatedAt)));
  return row ?? null;
}

/** The workspace's owner: who every request is when sign-in is off. */
export async function ownerUser(ex: Executor = db): Promise<SessionUser> {
  const [row] = await ex
    .select(sessionColumns)
    .from(users)
    .innerJoin(assignees, eq(assignees.userId, users.id))
    .where(eq(users.role, 'owner'));
  if (!row) throw new Error('The owner account is missing (migration 0032 creates it)');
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
    .where(and(eq(users.role, 'owner'), sql`${users.seedHash} is distinct from ${hash}`));
}

/** While the owner is the only account and has no email, the login screen doesn't ask for one. */
export async function passwordOnlySignIn() {
  return (await ownerUser()).email === null && (await db.$count(users)) === 1;
}

// ── signing in ──────────────────────────────────────────────────────────────────

const byEmail = (email: string) => sql`lower(${users.email}) = ${email.trim().toLowerCase()}`;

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
    .where(and(eq(users.role, 'owner'), isNull(users.email)));
  return owner ?? null;
}

/** The account if this is its password and it has access, or null — without saying which was wrong. */
export async function verifySignIn(
  user: Awaited<ReturnType<typeof signInAccount>>,
  password: string,
) {
  if (!password || password.length > MAX_PASSWORD_LENGTH) return null;
  const ok = await verifyPassword(password, user?.passwordHash ?? (await dummyHash()));
  return ok && user?.passwordHash && !user.deactivatedAt ? user : null;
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
  const [taken] = await ex.select().from(users).where(byEmail(email));
  if (!taken || taken.id === except) return;
  throw new BadRequestError(
    taken.deactivatedAt
      ? 'That email belongs to a deactivated account. Reactivate it instead.'
      : 'That email already has an account',
  );
}

// ── managing people (admins) ────────────────────────────────────────────────────

/** Everyone with an account, the owner first, deactivated people last. */
export async function listPeople() {
  return db
    .select({ ...sessionColumns, deactivatedAt: users.deactivatedAt, createdAt: users.createdAt })
    .from(users)
    .innerJoin(assignees, eq(assignees.userId, users.id))
    .orderBy(
      sql`${users.deactivatedAt} is not null`,
      sql`${users.role} <> 'owner'`,
      asc(sql`lower(${assignees.name})`),
    );
}

/** Someone other than the owner, whom nobody may demote, deactivate or reset. */
export async function manageable(ex: Executor, id: string) {
  const [user] = await ex.select().from(users).where(eq(users.id, id)).for('update');
  if (!user) throw new NotFoundError('Person not found');
  if (user.role === 'owner') throw new ForbiddenError("The owner's account can't be changed here");
  return user;
}

/** Unused links stop working with the access of whoever made them, or of whoever they are for. */
const dropLinks = (ex: Executor, id: string) =>
  ex
    .delete(accountLinks)
    .where(
      and(
        isNull(accountLinks.usedAt),
        sql`(${accountLinks.createdBy} = ${id} or ${accountLinks.userId} = ${id})`,
      ),
    );

export async function setRole(id: string, role: 'admin' | 'member') {
  await db.transaction(async (tx) => {
    await manageable(tx, id);
    await tx.update(users).set({ role }).where(eq(users.id, id));
    if (role === 'member') await dropLinks(tx, id);
  });
}

/** Ends access at once: every session is refused from the next request on. Their work stays. */
export async function deactivate(id: string, by: { id: string }) {
  if (id === by.id) throw new BadRequestError("You can't deactivate yourself");
  await db.transaction(async (tx) => {
    const user = await manageable(tx, id);
    if (user.deactivatedAt) return;
    await tx
      .update(users)
      .set({ deactivatedAt: new Date(), sessionVersion: sql`${users.sessionVersion} + 1` })
      .where(eq(users.id, id));
    await dropLinks(tx, id);
  });
}

export async function reactivate(id: string) {
  await db.transaction(async (tx) => {
    await manageable(tx, id);
    await tx.update(users).set({ deactivatedAt: null }).where(eq(users.id, id));
  });
}
