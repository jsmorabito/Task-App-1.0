import { and, asc, eq, isNull, or, sql } from 'drizzle-orm';
import { db, schema } from '../db';
import { ForbiddenError } from './errors';
import { lockAccount } from './users';

const { accountLinks, memberships, users, workspaces } = schema;

/**
 * Settings → Server, for the server owner alone: which workspaces and accounts there are, and
 * suspending an account everywhere. It never shows what is in a workspace; they see that only where
 * they were invited.
 */
export async function serverOverviewEverywhere() {
  const active = and(eq(memberships.workspaceId, workspaces.id), isNull(memberships.deactivatedAt));
  const [allWorkspaces, accounts] = await Promise.all([
    db
      .select({
        id: workspaces.id,
        name: workspaces.name,
        ownerEmail: sql<
          string | null
        >`max(${users.email}) filter (where ${memberships.role} = 'owner')`,
        members: sql<number>`count(${memberships.userId})::int`,
      })
      .from(workspaces)
      .leftJoin(memberships, active)
      .leftJoin(users, eq(users.id, memberships.userId))
      .groupBy(workspaces.id)
      .orderBy(asc(workspaces.createdAt)),
    db
      .select({
        id: users.id,
        email: users.email,
        isServerOwner: users.isServerOwner,
        suspendedAt: users.suspendedAt,
        workspaces: sql<number>`count(${memberships.userId})::int`,
      })
      .from(users)
      .leftJoin(
        memberships,
        and(eq(memberships.userId, users.id), isNull(memberships.deactivatedAt)),
      )
      .groupBy(users.id)
      .orderBy(sql`${users.isServerOwner} desc`, asc(sql`lower(${users.email})`)),
  ]);
  return { workspaces: allWorkspaces, accounts };
}

/** Ends their access to every workspace at once. What they own keeps working for its other members. */
export async function suspendEverywhere(id: string) {
  await db.transaction(async (tx) => {
    const account = await lockAccount(tx, id);
    if (account.isServerOwner) throw new ForbiddenError("The server owner can't be suspended");
    if (account.suspendedAt) return;
    await tx
      .update(users)
      .set({ suspendedAt: new Date(), sessionVersion: sql`${users.sessionVersion} + 1` })
      .where(eq(users.id, id));
    // Links they made, or that are for them, stop working too.
    await tx
      .delete(accountLinks)
      .where(
        and(
          isNull(accountLinks.usedAt),
          or(eq(accountLinks.userId, id), eq(accountLinks.createdBy, id)),
        ),
      );
  });
}

/** They sign in again; which workspaces they are in didn't change. */
export async function unsuspendEverywhere(id: string) {
  await db.transaction(async (tx) => {
    await lockAccount(tx, id);
    await tx.update(users).set({ suspendedAt: null }).where(eq(users.id, id));
  });
}
