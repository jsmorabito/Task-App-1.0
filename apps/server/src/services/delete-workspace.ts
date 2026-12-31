import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { db, schema } from '../db';
import { connectorsRunningIn } from './connector-runtime';
import { BadRequestError, ForbiddenError, NotFoundError } from './errors';
import { FIRST_WORKSPACE } from './scope';
import { inWorkspace } from './scoped';
import { activeMemberships, lockAccount, ownerUser, type SessionUser } from './users';

const { accountLinks, memberships, users, workspaces } = schema;

/**
 * What goes before the workspace itself, in this order: an issue holds on to its status and author's
 * name, everything else to a team or project. What hangs off these goes with them (FK cascades).
 * A new table with a `workspace_id` belongs here, and a row of it in workspaces.db.test.ts.
 */
const CONTENTS = [
  schema.issues,
  schema.externalLinks,
  schema.issueImages,
  schema.favorites,
  schema.favoriteFolders,
  schema.initiatives,
  schema.initiativeLabels,
  schema.projects,
  schema.teams,
  schema.assignees,
  schema.agentChats,
  schema.checklistItems,
  schema.sidebarPreferences,
  schema.connectorState,
  schema.oauthCodes,
  schema.oauthTokens,
  schema.memberships,
];

/**
 * Deletes a workspace and everything in it, for good: there is no trash for it. Only its owner may, by
 * typing its name (`confirm`). Accounts stay; whoever has no other workspace is signed out, as when they
 * are removed from their last one.
 */
export async function deleteWorkspace(confirm: string, by: SessionUser) {
  if (by.workspaceId === FIRST_WORKSPACE.workspaceId) {
    throw new BadRequestError("The server's first workspace can't be deleted");
  }
  // It would go on writing to a workspace that is gone, and an Obsidian folder belongs to one for good.
  const [running] = connectorsRunningIn(by);
  if (running) {
    throw new BadRequestError(
      `${running.name} syncs with this workspace. Turn that off on the server first.`,
    );
  }
  await db.transaction(async (tx) => {
    // Accounts before anything else, like everything that changes who is in a workspace.
    const people = await tx
      .select({ id: memberships.userId, deactivatedAt: memberships.deactivatedAt })
      .from(memberships)
      .where(inWorkspace(memberships, by))
      .orderBy(asc(memberships.userId));
    for (const { id } of people) await lockAccount(tx, id);
    // Nobody can join or add anything from here on.
    const [workspace] = await tx
      .select()
      .from(workspaces)
      .where(eq(workspaces.id, by.workspaceId))
      .for('update');
    if (!workspace) throw new NotFoundError('Workspace not found');
    if ((await ownerUser(by, tx)).id !== by.id) {
      throw new ForbiddenError("Only the workspace's owner can delete it");
    }
    if (confirm.trim() !== workspace.name) {
      throw new BadRequestError(`Type "${workspace.name}" to delete it`);
    }
    if ((await activeMemberships(tx, by.id)) < 2) {
      throw new BadRequestError(
        "This is your only workspace: without one you couldn't sign in. Create another one first.",
      );
    }
    for (const table of CONTENTS) await tx.delete(table).where(inWorkspace(table, by));
    await tx.delete(accountLinks).where(eq(accountLinks.workspaceId, by.workspaceId));
    await tx.delete(workspaces).where(eq(workspaces.id, by.workspaceId));

    const had = people.filter((p) => !p.deactivatedAt).map((p) => p.id);
    await tx
      .update(users)
      .set({ sessionVersion: sql`${users.sessionVersion} + 1` })
      .where(
        and(
          inArray(users.id, had),
          sql`not exists (${tx
            .select({ one: sql`1` })
            .from(memberships)
            .where(and(eq(memberships.userId, users.id), isNull(memberships.deactivatedAt)))})`,
        ),
      );
  });
}
