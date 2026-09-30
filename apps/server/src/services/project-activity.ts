import { and, count, desc, eq, isNull, ne, sql } from 'drizzle-orm';
import { db, schema, type Executor } from '../db';
import { NotFoundError } from './errors';
import { FEED_LIMIT, mergeFeed, progressPercent, updateSnapshot } from './project-activity-feed';
import type { AddProjectCommentInput, PostProjectUpdateInput } from './schemas';

const { projects, projectComments, projectUpdates, issues, workflowStates } = schema;

/** The insert of a row for a project that doesn't exist fails the FK: that is a 404, not a 500. */
function notFoundOnMissingProject(projectId: string) {
  return (e: unknown): never => {
    const code =
      (e as { code?: string; cause?: { code?: string } }).cause?.code ??
      (e as { code?: string }).code;
    throw code === '23503' ? new NotFoundError(`Project ${projectId} not found`) : e;
  };
}

async function assertProject(ex: Executor, projectId: string) {
  const [project] = await ex
    .select({ id: projects.id })
    .from(projects)
    .where(eq(projects.id, projectId));
  if (!project) throw new NotFoundError(`Project ${projectId} not found`);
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
export async function listProjectActivity(projectId: string) {
  const [, comments, updates] = await Promise.all([
    assertProject(db, projectId),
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
  return mergeFeed(comments, updates);
}

/** What the update composer previews: current progress and the last update's, if any. */
export async function getComposerContext(projectId: string) {
  const [, progress, last] = await Promise.all([
    assertProject(db, projectId),
    projectProgress(db, projectId),
    latestUpdate(db, projectId),
  ]);
  return {
    progress,
    lastUpdate: last ? { progress: last.progress, createdAt: last.createdAt } : null,
  };
}

export async function addProjectComment(input: AddProjectCommentInput, source = 'user') {
  const [comment] = await db
    .insert(projectComments)
    .values({ projectId: input.projectId, body: input.body, source })
    .returning()
    .catch(notFoundOnMissingProject(input.projectId));
  return comment!;
}

/** Posts an update, recording the project's progress now and the previous update's. */
export async function postProjectUpdate(input: PostProjectUpdateInput, source = 'user') {
  return db.transaction(async (tx) => {
    // One after another: a transaction is a single connection.
    const progress = await projectProgress(tx, input.projectId);
    const previous = await latestUpdate(tx, input.projectId);
    const [update] = await tx
      .insert(projectUpdates)
      .values({
        projectId: input.projectId,
        health: input.health,
        body: input.body,
        ...updateSnapshot(progress, previous),
        source,
      })
      .returning()
      .catch(notFoundOnMissingProject(input.projectId));
    return update!;
  });
}

export async function deleteProjectComment(id: string) {
  const [deleted] = await db
    .delete(projectComments)
    .where(eq(projectComments.id, id))
    .returning({ id: projectComments.id });
  if (!deleted) throw new NotFoundError(`Comment ${id} not found`);
}

export async function deleteProjectUpdate(id: string) {
  const [deleted] = await db
    .delete(projectUpdates)
    .where(eq(projectUpdates.id, id))
    .returning({ id: projectUpdates.id });
  if (!deleted) throw new NotFoundError(`Update ${id} not found`);
}
