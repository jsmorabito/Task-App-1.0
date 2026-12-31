import { and, asc, count, eq, inArray, isNull, ne, sql, type SQL } from 'drizzle-orm';
import { db, schema, type Executor } from '../db';
import { assertDescriptionBase, type WithDescriptionBase } from './description-base';
import { NotFoundError } from './errors';
import { assertDateRange, presentDates, startColumns, targetColumns } from './fuzzy-columns';
import { liveProject } from './live-projects';
import { progressPercent } from './project-activity-feed';
import type { Scope } from './scope';
import { inWorkspace } from './scoped';
import type {
  CreateInitiativeInput,
  InitiativeProjectInput,
  ListInitiativesInput,
  UpdateInitiativeInput,
} from './schemas';
import { teamSubtreeIds } from './teams';

const {
  initiatives,
  initiativeProjects,
  initiativeLabels,
  initiativeLabelLinks,
  projects,
  teams,
  issues,
  workflowStates,
} = schema;

export type Progress = { total: number; completed: number; percent: number };
const NO_PROGRESS: Progress = { total: 0, completed: 0, percent: 0 };

/**
 * Completed issues among the non-canceled, non-trashed issues of the linked projects — the same
 * definition as a project's or milestone's progress. An issue has one project and a link is unique
 * per (initiative, project), so each issue counts once per group without DISTINCT. `by` picks the
 * grouping: per initiative (the list) or per project (the detail page's project rows).
 */
async function progressBy(ex: Executor, by: 'initiative' | 'project', ids: string[]) {
  const out = new Map<string, Progress>();
  if (!ids.length) return out;
  const key = by === 'initiative' ? initiativeProjects.initiativeId : issues.projectId;
  const scope =
    by === 'initiative'
      ? inArray(initiativeProjects.initiativeId, ids)
      : inArray(issues.projectId, ids);
  const counted = and(scope, isNull(issues.deletedAt), ne(workflowStates.type, 'canceled'));
  const completed =
    sql<number>`count(*) filter (where ${workflowStates.type} = 'completed')`.mapWith(Number);
  const rows =
    by === 'initiative'
      ? await ex
          .select({ id: key, total: count(), completed })
          .from(initiativeProjects)
          .innerJoin(issues, eq(issues.projectId, initiativeProjects.projectId))
          .innerJoin(workflowStates, eq(workflowStates.id, issues.stateId))
          .where(counted)
          .groupBy(key)
      : await ex
          .select({ id: key, total: count(), completed })
          .from(issues)
          .innerJoin(workflowStates, eq(workflowStates.id, issues.stateId))
          .where(counted)
          .groupBy(key);
  for (const row of rows) {
    if (!row.id) continue;
    out.set(row.id, {
      total: row.total,
      completed: row.completed,
      percent: progressPercent(row.completed, row.total),
    });
  }
  return out;
}

/** The owning team for a write: `undefined` = not specified, `null` = none. Unknown = not found. */
async function resolveTeamId(
  ex: Executor,
  ref: { teamId?: string | null; teamKey?: string },
  scope: Scope,
): Promise<string | null | undefined> {
  if (ref.teamKey) {
    const [team] = await ex
      .select({ id: teams.id })
      .from(teams)
      .where(and(eq(teams.key, ref.teamKey.toUpperCase()), inWorkspace(teams, scope)));
    if (!team) throw new NotFoundError(`Team ${ref.teamKey} not found`);
    return team.id;
  }
  if (!ref.teamId) return ref.teamId;
  const [team] = await ex
    .select({ id: teams.id })
    .from(teams)
    .where(and(eq(teams.id, ref.teamId), inWorkspace(teams, scope)));
  if (!team) throw new NotFoundError(`Team ${ref.teamId} not found`);
  return team.id;
}

async function assertProjectsExist(ex: Executor, ids: string[], scope: Scope) {
  if (!ids.length) return;
  const found = await ex
    .select({ id: projects.id })
    .from(projects)
    .where(and(inArray(projects.id, ids), liveProject(scope)));
  const known = new Set(found.map((p) => p.id));
  const missing = ids.find((id) => !known.has(id));
  if (missing) throw new NotFoundError(`Project ${missing} not found`);
}

/**
 * Initiative label ids for these names, creating the missing ones. Names match regardless of case
 * (a unique index on lower(name)); the insert skips existing names, so concurrent writers can't
 * create a duplicate, and the select then returns whichever row won.
 */
async function labelIdsFor(ex: Executor, names: string[], scope: Scope) {
  const byLower = new Map<string, string>();
  for (const name of names.map((n) => n.trim()).filter(Boolean)) {
    if (!byLower.has(name.toLowerCase())) byLower.set(name.toLowerCase(), name);
  }
  if (!byLower.size) return [];
  await ex
    .insert(initiativeLabels)
    .values([...byLower.values()].map((name) => ({ workspaceId: scope.workspaceId, name })))
    .onConflictDoNothing();
  const rows = await ex
    .select({ id: initiativeLabels.id })
    .from(initiativeLabels)
    .where(
      and(
        inWorkspace(initiativeLabels, scope),
        inArray(sql`lower(${initiativeLabels.name})`, [...byLower.keys()]),
      ),
    );
  return rows.map((r) => r.id);
}

async function setLabels(ex: Executor, initiativeId: string, names: string[], scope: Scope) {
  await ex.delete(initiativeLabelLinks).where(eq(initiativeLabelLinks.initiativeId, initiativeId));
  const ids = await labelIdsFor(ex, names, scope);
  if (ids.length) {
    await ex.insert(initiativeLabelLinks).values(ids.map((labelId) => ({ initiativeId, labelId })));
  }
}

async function linkProjects(ex: Executor, initiativeId: string, projectIds: string[]) {
  if (!projectIds.length) return;
  await ex
    .insert(initiativeProjects)
    .values(projectIds.map((projectId) => ({ initiativeId, projectId })))
    .onConflictDoNothing();
}

async function assertInitiativeExists(ex: Executor, id: string, scope: Scope) {
  const [row] = await ex
    .select({ id: initiatives.id })
    .from(initiatives)
    .where(and(eq(initiatives.id, id), inWorkspace(initiatives, scope)));
  if (!row) throw new NotFoundError(`Initiative ${id} not found`);
}

const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name);

export async function listInitiatives(filter: ListInitiativesInput, scope: Scope) {
  const conditions: (SQL | undefined)[] = [inWorkspace(initiatives, scope)];
  if (filter.status) conditions.push(eq(initiatives.status, filter.status));
  if (filter.teamId || filter.teamKey) {
    // Like issue lists, a parent team's view includes its sub-teams'.
    const teamIds = await teamSubtreeIds(db, filter, scope);
    conditions.push(teamIds.length ? inArray(initiatives.teamId, teamIds) : sql`false`);
  }
  if (filter.projectId) {
    conditions.push(
      inArray(
        initiatives.id,
        db
          .select({ id: initiativeProjects.initiativeId })
          .from(initiativeProjects)
          .where(eq(initiativeProjects.projectId, filter.projectId)),
      ),
    );
  }
  const rows = await db.query.initiatives.findMany({
    where: and(...conditions),
    with: {
      team: true,
      labels: { with: { label: true } },
      projects: { with: { project: { columns: { deletedAt: true } } } },
    },
    orderBy: [asc(initiatives.name)],
  });
  const progress = await progressBy(
    db,
    'initiative',
    rows.map((r) => r.id),
  );
  return rows.map(({ labels, projects: links, ...rest }) => ({
    ...presentDates(rest),
    labels: labels.map((l) => l.label).toSorted(byName),
    // A trashed project keeps its link (for a restore) but doesn't count.
    projectCount: links.filter((l) => !l.project.deletedAt).length,
    progress: progress.get(rest.id) ?? NO_PROGRESS,
  }));
}

export async function getInitiative(id: string, scope: Scope) {
  const row = await db.query.initiatives.findFirst({
    where: and(eq(initiatives.id, id), inWorkspace(initiatives, scope)),
    with: {
      team: true,
      labels: { with: { label: true } },
      projects: { with: { project: true } },
    },
  });
  if (!row) throw new NotFoundError(`Initiative ${id} not found`);
  const live = row.projects.filter((l) => !l.project.deletedAt);
  const projectIds = live.map((l) => l.projectId);
  const [overall, perProject] = await Promise.all([
    progressBy(db, 'initiative', [row.id]),
    progressBy(db, 'project', projectIds),
  ]);
  const { labels, projects: links, ...rest } = row;
  return {
    ...presentDates(rest),
    labels: labels.map((l) => l.label).toSorted(byName),
    projects: links
      .filter((l) => !l.project.deletedAt)
      .map((l) => ({
        ...presentDates(l.project),
        progress: perProject.get(l.projectId) ?? NO_PROGRESS,
      }))
      .toSorted(byName),
    progress: overall.get(row.id) ?? NO_PROGRESS,
  };
}

export async function createInitiative(input: CreateInitiativeInput, scope: Scope) {
  assertDateRange(input.startDate, input.targetDate);
  const id = await db.transaction(async (tx) => {
    const teamId = await resolveTeamId(tx, input, scope);
    const projectIds = [...new Set(input.projectIds ?? [])];
    await assertProjectsExist(tx, projectIds, scope);
    const [initiative] = await tx
      .insert(initiatives)
      .values({
        workspaceId: scope.workspaceId,
        name: input.name,
        description: input.description,
        status: input.status,
        priority: input.priority,
        ...startColumns(input.startDate ?? null),
        ...targetColumns(input.targetDate ?? null),
        teamId,
      })
      .returning({ id: initiatives.id });
    if (input.labels?.length) await setLabels(tx, initiative!.id, input.labels, scope);
    await linkProjects(tx, initiative!.id, projectIds);
    return initiative!.id;
  });
  return getInitiative(id, scope);
}

export async function updateInitiative(
  id: string,
  patch: WithDescriptionBase<UpdateInitiativeInput>,
  scope: Scope,
) {
  await db.transaction(async (tx) => {
    if (patch.descriptionBase !== undefined) {
      const [saved] = await tx
        .select({ name: initiatives.name, description: initiatives.description })
        .from(initiatives)
        .where(and(eq(initiatives.id, id), inWorkspace(initiatives, scope)))
        .for('no key update');
      if (saved) assertDescriptionBase(patch, saved.description, `“${saved.name}”`);
    }
    const set: Partial<typeof initiatives.$inferInsert> = { updatedAt: new Date() };
    if (patch.name !== undefined) set.name = patch.name;
    if (patch.description !== undefined) set.description = patch.description;
    if (patch.status !== undefined) set.status = patch.status;
    if (patch.priority !== undefined) set.priority = patch.priority;
    if (patch.startDate !== undefined) Object.assign(set, startColumns(patch.startDate));
    if (patch.targetDate !== undefined) Object.assign(set, targetColumns(patch.targetDate));
    const teamId = await resolveTeamId(tx, patch, scope);
    if (teamId !== undefined) set.teamId = teamId;

    // Existence check and write in one statement, as updateProject does.
    const [updated] = await tx
      .update(initiatives)
      .set(set)
      .where(and(eq(initiatives.id, id), inWorkspace(initiatives, scope)))
      .returning();
    if (!updated) throw new NotFoundError(`Initiative ${id} not found`);
    // On the merged row, so a one-sided patch can't invert the range (the throw rolls it back).
    const dates = presentDates(updated);
    assertDateRange(dates.startDate, dates.targetDate);
    if (patch.labels) await setLabels(tx, id, patch.labels, scope);
  });
  return getInitiative(id, scope);
}

/** Its projects are untouched; only the links (and label links) go with it. */
export async function deleteInitiative(id: string, scope: Scope) {
  const [deleted] = await db
    .delete(initiatives)
    .where(and(eq(initiatives.id, id), inWorkspace(initiatives, scope)))
    .returning({ id: initiatives.id });
  if (!deleted) throw new NotFoundError(`Initiative ${id} not found`);
}

/** Idempotent: adding a project that is already in the initiative changes nothing. */
export async function addProjectToInitiative(
  { initiativeId, projectId }: InitiativeProjectInput,
  scope: Scope,
) {
  await db.transaction(async (tx) => {
    await assertInitiativeExists(tx, initiativeId, scope);
    await assertProjectsExist(tx, [projectId], scope);
    await linkProjects(tx, initiativeId, [projectId]);
  });
  return getInitiative(initiativeId, scope);
}

/** Idempotent: removing a project that isn't in the initiative changes nothing. */
export async function removeProjectFromInitiative(
  { initiativeId, projectId }: InitiativeProjectInput,
  scope: Scope,
) {
  await assertInitiativeExists(db, initiativeId, scope);
  await db
    .delete(initiativeProjects)
    .where(
      and(
        eq(initiativeProjects.initiativeId, initiativeId),
        eq(initiativeProjects.projectId, projectId),
      ),
    );
  return getInitiative(initiativeId, scope);
}

/** Every initiative label, for pickers. */
export async function listInitiativeLabels(scope: Scope) {
  const rows = await db.select().from(initiativeLabels).where(inWorkspace(initiativeLabels, scope));
  return rows.toSorted(byName);
}
