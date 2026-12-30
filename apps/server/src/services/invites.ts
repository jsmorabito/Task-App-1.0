import { and, desc, eq, gt, isNull, sql } from 'drizzle-orm';
import { hashPassword } from '../auth-core';
import { db, schema, type Executor } from '../db';
import { cleanPersonName } from './assignees';
import { BadRequestError, ForbiddenError, NotFoundError } from './errors';
import { generateToken, hashToken } from './oauth-core';
import {
  assertEmailFree,
  checkNewPassword,
  manageable,
  setPassword,
  type SessionUser,
} from './users';

const { accountLinks, assignees, users } = schema;

/**
 * Single-use links an admin copies and sends however they like: to join (`invite`) or to choose a new
 * password (`reset`). There is no email service and no open sign-up; an invite is the only way to get
 * an account. The token is shown once and stored only as a hash.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const INVITE_TTL_MS = 7 * DAY_MS;
const RESET_TTL_MS = DAY_MS;

const GONE = 'This link was already used, revoked or has expired. Ask for a new one.';

const usable = () => and(isNull(accountLinks.usedAt), gt(accountLinks.expiresAt, sql`now()`));

export async function createInvite(
  by: SessionUser,
  { email, role }: { email: string; role: 'admin' | 'member' },
) {
  const [owner] = await db
    .select({ email: users.email, name: assignees.name })
    .from(users)
    .innerJoin(assignees, eq(assignees.userId, users.id))
    .where(eq(users.role, 'owner'));
  // With a second account, the password alone no longer says who is signing in, and "Me" is nobody's name.
  if (!owner?.email) throw new BadRequestError('Set your email first: you will sign in with it');
  if (owner.name.toLowerCase() === 'me') {
    throw new BadRequestError('Choose your name first: "Me" would be confusing with two people');
  }
  await assertEmailFree(db, email);
  const token = generateToken(32);
  const clean = email.trim().toLowerCase();
  await db.transaction(async (tx) => {
    // Inviting again replaces the earlier link.
    await tx
      .delete(accountLinks)
      .where(
        and(
          eq(accountLinks.kind, 'invite'),
          eq(accountLinks.email, clean),
          isNull(accountLinks.usedAt),
        ),
      );
    await tx.insert(accountLinks).values({
      kind: 'invite',
      tokenHash: hashToken(token),
      email: clean,
      role,
      createdBy: by.id,
      expiresAt: new Date(Date.now() + INVITE_TTL_MS),
    });
  });
  return { token };
}

/** Invites nobody has used yet. Never includes the link: only its hash is kept. */
export async function listInvites() {
  return db
    .select({
      id: accountLinks.id,
      email: accountLinks.email,
      role: accountLinks.role,
      expiresAt: accountLinks.expiresAt,
    })
    .from(accountLinks)
    .where(and(eq(accountLinks.kind, 'invite'), usable()))
    .orderBy(desc(accountLinks.createdAt));
}

export async function revokeInvite(id: string) {
  await db
    .delete(accountLinks)
    .where(
      and(eq(accountLinks.id, id), eq(accountLinks.kind, 'invite'), isNull(accountLinks.usedAt)),
    );
}

/** A link for someone who lost their password. Nobody can make one for the owner: it'd be a way in. */
export async function createReset(by: SessionUser, userId: string) {
  const token = generateToken(32);
  await db.transaction(async (tx) => {
    const user = await manageable(tx, userId);
    if (user.deactivatedAt) throw new BadRequestError('Reactivate this person first');
    await tx
      .delete(accountLinks)
      .where(and(eq(accountLinks.userId, userId), isNull(accountLinks.usedAt)));
    await tx.insert(accountLinks).values({
      kind: 'reset',
      tokenHash: hashToken(token),
      userId,
      createdBy: by.id,
      expiresAt: new Date(Date.now() + RESET_TTL_MS),
    });
  });
  return { token };
}

/** What the page behind a link shows. Doesn't use it up. */
export async function describeLink(token: string) {
  const [link] = await db
    .select({
      kind: accountLinks.kind,
      email: sql<string>`coalesce(${accountLinks.email}, ${users.email})`,
    })
    .from(accountLinks)
    .leftJoin(users, eq(users.id, accountLinks.userId))
    .where(and(eq(accountLinks.tokenHash, hashToken(token)), usable()));
  if (!link) throw new NotFoundError(GONE);
  return link;
}

/**
 * Uses the link up. The conditional update lets only one of two simultaneous uses win; if the rest of
 * the transaction fails (a taken name), it rolls back and the link still works.
 */
async function consume(tx: Executor, token: string, kind: 'invite' | 'reset') {
  const [link] = await tx
    .update(accountLinks)
    .set({ usedAt: new Date() })
    .where(and(eq(accountLinks.tokenHash, hashToken(token)), eq(accountLinks.kind, kind), usable()))
    .returning();
  if (!link) throw new NotFoundError(GONE);
  return link;
}

export async function join(input: { token: string; name: string; password: string }) {
  const name = cleanPersonName(input.name);
  checkNewPassword(input.password);
  // Before hashing: scrypt is deliberately slow, and a stranger can call this.
  await describeLink(input.token);
  const passwordHash = await hashPassword(input.password);
  return db.transaction(async (tx) => {
    const link = await consume(tx, input.token, 'invite');
    if (!link.email || !link.role || link.role === 'owner') throw new ForbiddenError(GONE);
    await assertEmailFree(tx, link.email);
    const [user] = await tx
      .insert(users)
      .values({ email: link.email, role: link.role, passwordHash })
      .returning();
    const [person] = await tx
      .insert(assignees)
      .values({ kind: 'person', name, userId: user!.id })
      .onConflictDoNothing()
      .returning({ id: assignees.id });
    if (!person) throw new BadRequestError(`The name ${name} is taken. Choose another one.`);
    return user!;
  });
}

export async function resetPassword(input: { token: string; password: string }) {
  checkNewPassword(input.password);
  await describeLink(input.token);
  return db.transaction(async (tx) => {
    const link = await consume(tx, input.token, 'reset');
    return setPassword(tx, link.userId!, input.password);
  });
}
