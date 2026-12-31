import { and, count, desc, eq, isNull, ne, sql } from 'drizzle-orm';
import { db, schema, type Executor } from '../db';
import { credit, type Actor } from './actor';
import type { Scope } from './scope';
import { ofWorkspaceProject } from './scoped';
import { withPeople } from './people';
import { isAdmin, type SessionUser } from './users';
import { ForbiddenError, NotFoundError } from './errors';
import { assertLiveProject } from './live-projects';
import { FEED_LIMIT, mergeFeed, progressPercent, updateSnapshot } from './project-activity-feed';
import type { AddProjectCommentInput, PostProjectUpdateInput } from './schemas';

const { projectComments, projectUpdates, issues, workflowStates } = schema;

/** The insert of a row for a project that doesn't exist fails the FK: that is a 404, not a 500. */
function notFoundOnMissingProject(projectId: string) {
  return (e: unknown): never => {
    const code =
      (e as { code?: string; cause?: { code?: string } }).cause?.code ??
      (e as { code?: string }).code;
    throw code === '23503' ? new NotFoundError(`Project ${projectId} not found`) : e;
  };
}

/**
 * The project's progress right now: the % of its non-canceled issues that are completed (the same
 * definition as a milestone's, see `listMilestones`).
 */
export async function projectProgress(ex: Executor, projectId: string) {
  const [row] = await ex
    .select({
      total: count(),
      completed: sql<number>`count(*) filter (where ${workflowStates.type} = 'completed')`.mapWith(
        Number,
      ),
    })
    .from(issues)
    .innerJoin(workflowStates, eq(workflowStates.id, issues.stateId))
    .where(
      and(
        eq(issues.projectId, projectId),
        isNull(issues.deletedAt),
        ne(workflowStates.type, 'canceled'),
      ),
    );
  return progressPercent(row?.completed ?? 0, row?.total ?? 0);
}

async function latestUpdate(ex: Executor, projectId: string) {
  const [row] = await ex
    .select()
    .from(projectUpdates)
    .where(eq(projectUpdates.projectId, projectId))
    .orderBy(desc(projectUpdates.createdAt))
    .limit(1);
  return row;
}

/** Comments and updates together, newest first (each entry: `kind`, `id`, `at`, `row`). */
export async function listProjectActivity(projectId: string, scope: Scope) {
  const [, comments, updates] = await Promise.all([
    assertLiveProject(db, projectId, scope),
    db
      .select()
      .from(projectComments)
      .where(eq(projectComments.projectId, projectId))
      .orderBy(desc(projectComments.createdAt))
      .limit(FEED_LIMIT),
    db
      .select()
      .from(projectUpdates)
      .where(eq(projectUpdates.projectId, projectId))
      .orderBy(desc(projectUpdates.createdAt))
      .limit(FEED_LIMIT),
  ]);
  return mergeFeed(await withPeople(db, comments, scope), await withPeople(db, updates, scope));
}

/** What the update composer previews: current progress and the last update's, if any. */
export async function getComposerContext(projectId: string, scope: Scope) {
  const [, progress, last] = await Promise.all([
    assertLiveProject(db, projectId, scope),
    projectProgress(db, projectId),
    latestUpdate(db, projectId),
  ]);
  return {
    progress,
    lastUpdate: last ? { progress: last.progress, createdAt: last.createdAt } : null,
  };
}

export async function addProjectComment(input: AddProjectCommentInput, actor: Actor) {
  await assertLiveProject(db, input.projectId, actor);
  const [comment] = await db
    .insert(projectComments)
    .values({ projectId: input.projectId, body: input.body, ...credit(actor) })
    .returning()
    .catch(notFoundOnMissingProject(input.projectId));
  return comment!;
}

/** Posts an update, recording the project's progress now and the previous update's. */
export async function postProjectUpdate(input: PostProjectUpdateInput, actor: Actor) {
  return db.transaction(async (tx) => {
    // One after another: a transaction is a single connection.
    await assertLiveProject(tx, input.projectId, actor);
    const progress = await projectProgress(tx, input.projectId);
    const previous = await latestUpdate(tx, input.projectId);
    const [update] = await tx
      .insert(projectUpdates)
      .values({
        projectId: input.projectId,
        health: input.health,
        body: input.body,
        ...updateSnapshot(progress, previous),
        ...credit(actor),
      })
      .returning()
      .catch(notFoundOnMissingProject(input.projectId));
    return update!;
  });
}

/** One's own, or anyone's for an admin. */
function assertMayDelete(row: { userId: string | null }, user: SessionUser, what: string) {
  if (row.userId !== user.id && !isAdmin(user)) {
    throw new ForbiddenError(`Only its author or an admin can delete this ${what}`);
  }
}

export async function deleteProjectComment(id: string, user: SessionUser) {
  const [row] = await db
    .select()
    .from(projectComments)
    .where(and(eq(projectComments.id, id), ofWorkspaceProject(projectComments.projectId, user)));
  if (!row) throw new NotFoundError(`Comment ${id} not found`);
  assertMayDelete(row, user, 'comment');
  await db.delete(projectComments).where(eq(projectComments.id, id));
}

export async function deleteProjectUpdate(id: string, user: SessionUser) {
  const [row] = await db
    .select()
    .from(projectUpdates)
    .where(and(eq(projectUpdates.id, id), ofWorkspaceProject(projectUpdates.projectId, user)));
  if (!row) throw new NotFoundError(`Update ${id} not found`);
  assertMayDelete(row, user, 'update');
  await db.delete(projectUpdates).where(eq(projectUpdates.id, id));
}
