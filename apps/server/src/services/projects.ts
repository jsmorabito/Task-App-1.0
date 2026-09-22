import { eq } from 'drizzle-orm';
import { db, schema } from '../db';
import { NotFoundError } from './errors';
import { notifyIssue } from './events';
import type { CreateProjectInput, ListProjectsInput, UpdateProjectInput } from './schemas';

const { projects, issues } = schema;

export async function listProjects(filter: ListProjectsInput = {}) {
  return db.query.projects.findMany({
    where: filter.status ? eq(projects.status, filter.status) : undefined,
    orderBy: (p, { asc }) => [asc(p.name)],
  });
}

export async function getProject(id: string) {
  const project = await db.query.projects.findFirst({ where: eq(projects.id, id) });
  if (!project) throw new NotFoundError(`Project ${id} not found`);
  return project;
}

export async function createProject(input: CreateProjectInput) {
  const [project] = await db.insert(projects).values(input).returning();
  return project!;
}

export async function updateProject(id: string, patch: UpdateProjectInput) {
  const set: Partial<typeof projects.$inferInsert> = { updatedAt: new Date() };
  if (patch.name !== undefined) set.name = patch.name;
  if (patch.description !== undefined) set.description = patch.description;
  if (patch.status !== undefined) set.status = patch.status;
  if (patch.targetDate !== undefined) set.targetDate = patch.targetDate;

  // Existence check and write are one statement, so a concurrent delete can't slip in between
  // a separate check and the update (which would otherwise return undefined instead of 404ing).
  const [project] = await db.update(projects).set(set).where(eq(projects.id, id)).returning();
  if (!project) throw new NotFoundError(`Project ${id} not found`);
  return project;
}

export async function deleteProject(id: string) {
  await db.transaction(async (tx) => {
    // `issues.project_id` is ON DELETE SET NULL, so the delete below unassigns these issues at
    // the DB level — but that bypasses the service layer, so each one needs its own notifyIssue
    // (see services/issues.ts) or connectors/live clients never learn the issue changed.
    const affected = await tx
      .select({ id: issues.id })
      .from(issues)
      .where(eq(issues.projectId, id));

    const [deleted] = await tx
      .delete(projects)
      .where(eq(projects.id, id))
      .returning({ id: projects.id });
    if (!deleted) throw new NotFoundError(`Project ${id} not found`);

    for (const issue of affected) await notifyIssue(tx, { type: 'upsert', id: issue.id });
  });
}
