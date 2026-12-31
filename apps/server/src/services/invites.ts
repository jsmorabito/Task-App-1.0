import { and, desc, eq, gt, isNull, ne, sql } from 'drizzle-orm';
import { hashPassword } from '../auth-core';
import { db, schema, type Executor } from '../db';
import { nameOwner } from './assignees';
import { BadRequestError, ForbiddenError, NotFoundError } from './errors';
import { generateToken, hashToken } from './oauth-core';
import type { Scope } from './scope';
import { inWorkspace } from './scoped';
import {
  activeMemberships,
  assertEmailFree,
  byEmail,
  checkNewPassword,
  lockAccount,
  manageable,
  ownerUser,
  serverOwner,
  setPassword,
  type SessionUser,
} from './users';
import { addMember } from './workspaces';

const { accountLinks, memberships, users, workspaces } = schema;

/**
 * Single-use links an admin copies and sends however they like: to join (`invite`) or to choose a new
 * password (`reset`). There is no email service and no open sign-up; an invite is the only way to get
 * an account. An invite is to one workspace, and someone who has an account joins with it. The token is
 * shown once and stored only as a hash.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const INVITE_TTL_MS = 7 * DAY_MS;
const RESET_TTL_MS = DAY_MS;

const GONE = 'This link was already used, revoked or has expired. Ask for a new one.';

const usable = () => and(isNull(accountLinks.usedAt), gt(accountLinks.expiresAt, sql`now()`));

const invitesTo = ({ workspaceId }: Scope) => eq(accountLinks.workspaceId, workspaceId);

export async function createInvite(
  by: SessionUser,
  { email, role }: { email: string; role: 'admin' | 'member' },
) {
  const owner = await ownerUser(by);
  // With a second account, the password alone no longer says who is signing in.
  const { email: ownerEmail } = owner;
  if (!ownerEmail) throw new BadRequestError('Set your email first: you will sign in with it');
  await assertServerOwnerHasEmail();
  // Only about this workspace: an account elsewhere is none of the inviter's business.
  const [here] = await db
    .select({ deactivatedAt: memberships.deactivatedAt })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(byEmail(email), inWorkspace(memberships, by)));
  if (here) {
    throw new BadRequestError(
      here.deactivatedAt
        ? 'This person was removed from the workspace. Restore them instead.'
        : 'This person is already in the workspace',
    );
  }
  const token = generateToken(32);
  const clean = email.trim().toLowerCase();
  const ownerName = await db.transaction(async (tx) => {
    // Inviting again replaces this workspace's earlier link.
    await tx
      .delete(accountLinks)
      .where(
        and(
          eq(accountLinks.kind, 'invite'),
          invitesTo(by),
          eq(accountLinks.email, clean),
          isNull(accountLinks.usedAt),
        ),
      );
    await tx.insert(accountLinks).values({
      kind: 'invite',
      workspaceId: by.workspaceId,
      tokenHash: hashToken(token),
      email: clean,
      role,
      createdBy: by.id,
      expiresAt: new Date(Date.now() + INVITE_TTL_MS),
    });
    return nameOwner(tx, { ...owner, userId: owner.id, email: ownerEmail });
  });
  // `named`: what the owner is called from now on, when this gave them their name.
  return { token, named: ownerName === owner.name ? null : ownerName };
}

/** Invites nobody has used yet. Never includes the link: only its hash is kept. */
export async function listInvites(scope: Scope) {
  return db
    .select({
      id: accountLinks.id,
      email: accountLinks.email,
      role: accountLinks.role,
      expiresAt: accountLinks.expiresAt,
    })
    .from(accountLinks)
    .where(and(eq(accountLinks.kind, 'invite'), invitesTo(scope), usable()))
    .orderBy(desc(accountLinks.createdAt));
}

export async function revokeInvite(id: string, scope: Scope) {
  await db
    .delete(accountLinks)
    .where(
      and(
        eq(accountLinks.id, id),
        eq(accountLinks.kind, 'invite'),
        invitesTo(scope),
        isNull(accountLinks.usedAt),
      ),
    );
}

/**
 * Whether `by` may reset someone's password. A reset takes over the account, and with it every
 * workspace that person is in, so an admin may only where they could manage them in all of those. The
 * server owner may for anyone but themselves (OWNER_PASSWORD_HASH is their way back in).
 */
async function mayReset(ex: Executor, by: string, userId: string) {
  const rows = await ex
    .select({ id: users.id, isServerOwner: users.isServerOwner, suspendedAt: users.suspendedAt })
    .from(users)
    .where(sql`${users.id} in (${by}, ${userId})`);
  const [maker, target] = [by, userId].map((id) => rows.find((row) => row.id === id));
  if (!maker || maker.suspendedAt || !target || target.isServerOwner) return false;
  if (maker.isServerOwner) return true;
  const theirs = await ex
    .select({ workspaceId: memberships.workspaceId, role: memberships.role })
    .from(memberships)
    .where(and(eq(memberships.userId, userId), isNull(memberships.deactivatedAt)));
  const managed = await ex
    .select({ workspaceId: memberships.workspaceId })
    .from(memberships)
    .where(
      and(
        eq(memberships.userId, by),
        isNull(memberships.deactivatedAt),
        ne(memberships.role, 'member'),
      ),
    );
  const mine = new Set(managed.map((m) => m.workspaceId));
  return theirs.every((m) => m.role !== 'owner' && mine.has(m.workspaceId));
}

/** With the account locked: replaces its unused reset links with a new one. */
async function makeReset(tx: Executor, by: string, userId: string) {
  if (!(await mayReset(tx, by, userId))) {
    throw new ForbiddenError("Only the server owner can reset this person's password");
  }
  const token = generateToken(32);
  await tx
    .delete(accountLinks)
    .where(and(eq(accountLinks.userId, userId), isNull(accountLinks.usedAt)));
  await tx.insert(accountLinks).values({
    kind: 'reset',
    tokenHash: hashToken(token),
    userId,
    createdBy: by,
    expiresAt: new Date(Date.now() + RESET_TTL_MS),
  });
  return { token };
}

/** A link for someone in the workspace who lost their password. */
export async function createReset(by: SessionUser, userId: string) {
  return db.transaction(async (tx) => {
    const account = await lockAccount(tx, userId);
    const member = await manageable(tx, userId, by);
    // Also where they are only a member: a reset opens the whole account.
    if (account.isServerOwner) {
      throw new ForbiddenError("The server owner's password can't be reset here");
    }
    if (member.deactivatedAt) throw new BadRequestError('Restore this person first');
    if (account.suspendedAt) {
      throw new BadRequestError(
        'This account is suspended on this server, so it could not sign in',
      );
    }
    return makeReset(tx, by.id, userId);
  });
}

/** The server owner's, for any account: a workspace's owner has nobody else to ask. */
export async function createResetEverywhere(by: { id: string }, userId: string) {
  return db.transaction(async (tx) => {
    const account = await lockAccount(tx, userId);
    if (account.isServerOwner) {
      throw new ForbiddenError("The server owner's password can't be reset here");
    }
    if (account.suspendedAt) throw new BadRequestError('Restore this account first');
    if ((await activeMemberships(tx, userId)) === 0) {
      throw new BadRequestError('This account is in no workspace, so it could not sign in');
    }
    return makeReset(tx, by.id, userId);
  });
}

/**
 * What the page behind a link shows, without using it up. An invite says whether its email has an
 * account, since whoever holds the link needs to know what to enter; creating the invite didn't.
 */
export async function describeLink(token: string) {
  const [link] = await db
    .select({
      kind: accountLinks.kind,
      email: sql<string>`coalesce(${accountLinks.email}, ${users.email})`,
      workspace: workspaces.name,
      slug: workspaces.slug,
      userId: accountLinks.userId,
      createdBy: accountLinks.createdBy,
    })
    .from(accountLinks)
    .leftJoin(users, eq(users.id, accountLinks.userId))
    .leftJoin(workspaces, eq(workspaces.id, accountLinks.workspaceId))
    .where(and(eq(accountLinks.tokenHash, hashToken(token)), usable()));
  if (!link) throw new NotFoundError(GONE);
  const { kind, email, workspace, slug, userId, createdBy } = link;
  // They may have joined another workspace since the link was made.
  if (kind === 'reset' && !(await mayReset(db, createdBy, userId!))) throw new NotFoundError(GONE);
  const accountId = kind === 'reset' ? userId : ((await accountOf(email))?.id ?? null);
  if (!accountId) await assertServerOwnerHasEmail();
  return { kind, email, workspace, slug, accountId };
}

/**
 * A new OWNER_PASSWORD_HASH clears the server owner's email. Until they set it again, an address nobody
 * has may be theirs, and a new account would take it from them for good.
 */
async function assertServerOwnerHasEmail() {
  if ((await serverOwner()).email === null) {
    throw new BadRequestError(
      'Whoever runs this server must set their email in Settings → Account before anyone new can join',
    );
  }
}

async function accountOf(email: string) {
  const [account] = await db.select({ id: users.id }).from(users).where(byEmail(email));
  return account;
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

/** Joining with a new account: the invited email has none. */
export async function joinWithNewAccount(input: { token: string; name: string; password: string }) {
  checkNewPassword(input.password);
  // Before hashing: scrypt is deliberately slow, and a stranger can call this.
  await describeLink(input.token);
  const passwordHash = await hashPassword(input.password);
  return db.transaction(async (tx) => {
    const { email, workspaceId, role } = await consumeInvite(tx, input.token);
    await assertEmailFree(tx, email);
    const [user] = await tx.insert(users).values({ email, passwordHash }).returning();
    await addMember(tx, { workspaceId }, user!.id, { role, name: input.name });
    return user!;
  });
}

/**
 * Joining with the account the invited email has. The caller has proved whose it is, with a session or
 * the password. Without a name, they keep the one they go by elsewhere.
 */
export async function joinWithAccount(input: { token: string; userId: string; name?: string }) {
  return db.transaction(async (tx) => {
    // The account first, like everything else that locks both.
    const account = await lockAccount(tx, input.userId);
    const { email, workspaceId, role } = await consumeInvite(tx, input.token);
    if (account.email?.toLowerCase() !== email) throw new ForbiddenError(GONE);
    if (account.suspendedAt) throw new ForbiddenError('This account is suspended on this server');
    await addMember(tx, { workspaceId }, account.id, { role, name: input.name });
    return account;
  });
}

async function consumeInvite(tx: Executor, token: string) {
  const { email, workspaceId, role } = await consume(tx, token, 'invite');
  if (!email || !workspaceId || !role || role === 'owner') throw new ForbiddenError(GONE);
  return { email, workspaceId, role };
}

export async function resetPassword(input: { token: string; password: string }) {
  checkNewPassword(input.password);
  const { accountId } = await describeLink(input.token);
  if (!accountId) throw new NotFoundError(GONE);
  return db.transaction(async (tx) => {
    await lockAccount(tx, accountId);
    const link = await consume(tx, input.token, 'reset');
    // Again, now that nobody can add them to a workspace meanwhile.
    if (!(await mayReset(tx, link.createdBy, link.userId!))) throw new NotFoundError(GONE);
    return setPassword(tx, link.userId!, input.password);
  });
}
