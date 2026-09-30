import { and, asc, count, eq, isNull, ne, sql } from 'drizzle-orm';
import { db, schema } from '../db';
import { BadRequestError, NotFoundError } from './errors';
import { notifyIssue } from './events';
import type { CreateMilestoneInput, ReorderMilestonesInput, UpdateMilestoneInput } from './schemas';

const { projectMilestones, projects, issues, workflowStates } = schema;

/**
 * A project's milestones in their manual order, each with its progress:
 * `total` counts the milestone's issues that aren't canceled, `completed` those that are done.
 */
export async function listMilestones(projectId: string) {
  const [rows, counts] = await Promise.all([
    db
      .select()
      .from(projectMilestones)
      .where(eq(projectMilestones.projectId, projectId))
      .orderBy(asc(projectMilestones.sortOrder), asc(projectMilestones.createdAt)),
    db
      .select({
        milestoneId: issues.milestoneId,
        total: count(),
        completed:
          sql<number>`count(*) filter (where ${workflowStates.type} = 'completed')`.mapWith(Number),
      })
      .from(issues)
      .innerJoin(workflowStates, eq(workflowStates.id, issues.stateId))
      .where(
        and(
          eq(issues.projectId, projectId),
          isNull(issues.deletedAt),
          ne(workflowStates.type, 'canceled'),
        ),
      )
      .groupBy(issues.milestoneId),
  ]);
  const byId = new Map(counts.map((c) => [c.milestoneId, c]));
  return rows.map((m) => ({
    ...m,
    progress: { total: byId.get(m.id)?.total ?? 0, completed: byId.get(m.id)?.completed ?? 0 },
  }));
}

export async function getMilestone(id: string) {
  const milestone = await db.query.projectMilestones.findFirst({
    where: eq(projectMilestones.id, id),
  });
  if (!milestone) throw new NotFoundError(`Milestone ${id} not found`);
  return milestone;
}

export async function createMilestone(input: CreateMilestoneInput) {
  const [project] = await db
    .select({ id: projects.id })
    .from(projects)
    .where(eq(projects.id, input.projectId));
  if (!project) throw new NotFoundError(`Project ${input.projectId} not found`);
  // A delete of the project between the check and the insert fails the FK, which is fine.
  const [milestone] = await db
    .insert(projectMilestones)
    .values({
      ...input,
      // Last in the list. Concurrent creates can tie; createdAt breaks it.
      sortOrder: sql`(
        select coalesce(max(${projectMilestones.sortOrder}), 0) + 1
        from ${projectMilestones}
        where ${projectMilestones.projectId} = ${input.projectId}
      )`,
    })
    .returning();
  return milestone!;
}

export async function updateMilestone(id: string, patch: UpdateMilestoneInput) {
  const set: Partial<typeof projectMilestones.$inferInsert> = { updatedAt: new Date() };
  if (patch.name !== undefined) set.name = patch.name;
  if (patch.description !== undefined) set.description = patch.description;
  if (patch.targetDate !== undefined) set.targetDate = patch.targetDate;

  const [milestone] = await db
    .update(projectMilestones)
    .set(set)
    .where(eq(projectMilestones.id, id))
    .returning();
  if (!milestone) throw new NotFoundError(`Milestone ${id} not found`);
  return milestone;
}

/**
 * Makes `ids` the project's milestone order. `ids` must be exactly the project's milestones;
 * only rows whose position changes are written, all in one transaction.
 */
export async function reorderMilestones({ projectId, ids }: ReorderMilestonesInput) {
  await db.transaction(async (tx) => {
    const rows = await tx
      .select({ id: projectMilestones.id, sortOrder: projectMilestones.sortOrder })
      .from(projectMilestones)
      .where(eq(projectMilestones.projectId, projectId))
      // Serializes concurrent reorders of the same project. (A concurrent create isn't blocked; at
      // worst it ties with the last position, and createdAt breaks the tie.)
      .for('update');
    const current = new Map(rows.map((r) => [r.id, r.sortOrder]));
    if (new Set(ids).size !== ids.length || ids.length !== rows.length) {
      throw new BadRequestError("Reorder must list each of the project's milestones exactly once");
    }
    for (const [i, id] of ids.entries()) {
      if (!current.has(id)) {
        throw new BadRequestError(`Milestone ${id} is not in project ${projectId}`);
      }
      if (current.get(id) === i + 1) continue;
      await tx
        .update(projectMilestones)
        .set({ sortOrder: i + 1, updatedAt: new Date() })
        .where(eq(projectMilestones.id, id));
    }
  });
}

export async function deleteMilestone(id: string) {
  await db.transaction(async (tx) => {
    // `issues.milestone_id` is ON DELETE SET NULL: the issues stay in the project, milestone-less.
    // That bypasses the service layer, so notify each one (same as deleteProject).
    const affected = await tx
      .select({ id: issues.id })
      .from(issues)
      .where(eq(issues.milestoneId, id));

    const [deleted] = await tx
      .delete(projectMilestones)
      .where(eq(projectMilestones.id, id))
      .returning({ id: projectMilestones.id });
    if (!deleted) throw new NotFoundError(`Milestone ${id} not found`);

    for (const issue of affected) await notifyIssue(tx, { type: 'upsert', id: issue.id });
  });
}
