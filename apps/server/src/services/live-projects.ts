import { and, eq, isNull } from 'drizzle-orm';
import { schema, type Executor } from '../db';
import { NotFoundError } from './errors';
import type { Scope } from './scope';
import { inWorkspace } from './scoped';

const { projects } = schema;

/** A project of this workspace that isn't in the trash. Any query that lists or checks projects must add it. */
export const liveProject = (scope: Scope) =>
  and(inWorkspace(projects, scope), isNull(projects.deletedAt));

/**
 * Throws unless `projectId` names a project that exists and isn't in the trash. Anything that
 * attaches something to a project (an issue, a milestone, a comment, an initiative link) checks
 * this first, so nothing is added to a trashed one.
 */
export async function assertLiveProject(ex: Executor, projectId: string, scope: Scope) {
  // Locked, so a check racing `deleteProject()` (which holds the row FOR UPDATE) waits for it and
  // then sees `deletedAt`; a plain read would pass, and the issue would land in a trashed project.
  const [project] = await ex
    .select({ deletedAt: projects.deletedAt })
    .from(projects)
    .where(and(eq(projects.id, projectId), inWorkspace(projects, scope)))
    .for('key share');
  if (!project) throw new NotFoundError(`Project ${projectId} not found`);
  if (project.deletedAt) throw new NotFoundError(`Project ${projectId} is in the trash`);
}

/** `liveProject` plus an id match, for single-row lookups. */
export const liveProjectById = (id: string, scope: Scope) =>
  and(eq(projects.id, id), liveProject(scope));
