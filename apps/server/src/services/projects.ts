import { and, asc, count, desc, eq, inArray, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import { db, schema } from '../db';
import type { ProjectTrashedLinks } from '../db/schema';
import type { Actor } from './actor';
import { assertDescriptionBase, type WithDescriptionBase } from './description-base';
import { BadRequestError, NotFoundError } from './errors';
import { todayISO } from '../lib/dates';
import { notifyIssue } from './events';
import {
  assertDateRange,
  presentDates,
  startColumns,
  targetColumns,
  tokenOf,
} from './fuzzy-columns';
import { recordChanges, snapshotIssue } from './history';
import { createIssue, purgeDate, RETENTION_MS } from './issues';
import { liveProject, liveProjectById } from './live-projects';
import { isParked, pickNextAction } from './next-actions-order';
import type { Scope } from './scope';
import { inWorkspace } from './scoped';
import type {
  AddProjectIssueInput,
  CreateProjectInput,
  ListProjectsInput,
  UpdateProjectInput,
} from './schemas';
import { listTeams } from './teams';

const { projects, issues, workflowStates, teams, projectMilestones, recurringIssues, assignees } =
  schema;

export async function listProjects(filter: ListProjectsInput, scope: Scope) {
  const rows = await db.query.projects.findMany({
    where: and(liveProject(scope), filter.status ? eq(projects.status, filter.status) : undefined),
    orderBy: (p, { asc }) => [asc(p.name)],
  });
  return rows.map(presentDates);
}

/**
 * A project by id. One in the trash is "not found" unless `includeDeleted` (its own page, which
 * offers Restore); it then carries `deletedAt` and `purgeAt`.
 */
export async function getProject(id: string, scope: Scope, { includeDeleted = false } = {}) {
  const row = await db.query.projects.findFirst({
    where: and(eq(projects.id, id), inWorkspace(projects, scope)),
  });
  if (!row) throw new NotFoundError(`Project ${id} not found`);
  if (row.deletedAt && !includeDeleted) throw new NotFoundError(`Project ${id} is in the trash`);
  const { trashedLinks: _, ...project } = row;
  const [issueCount] = await db
    .select({ n: count() })
    .from(issues)
    .where(and(eq(issues.projectId, id), isNull(issues.deletedAt)));
  return {
    ...presentDates(project),
    purgeAt: purgeDate(row.deletedAt),
    issueCount: issueCount!.n,
  };
}

export async function createProject(
  { startDate, targetDate, ...input }: CreateProjectInput,
  scope: Scope,
) {
  assertDateRange(startDate, targetDate);
  const [project] = await db
    .insert(projects)
    .values({
      ...input,
      workspaceId: scope.workspaceId,
      goal: input.goal || null,
      ...startColumns(startDate ?? null),
      ...targetColumns(targetDate ?? null),
    })
    .returning();
  return presentDates(project!);
}

export async function updateProject(
  id: string,
  patch: WithDescriptionBase<UpdateProjectInput>,
  scope: Scope,
) {
  const set: Partial<typeof projects.$inferInsert> = { updatedAt: new Date() };
  if (patch.name !== undefined) set.name = patch.name;
  if (patch.description !== undefined) set.description = patch.description;
  if (patch.goal !== undefined) set.goal = patch.goal || null;
  if (patch.status !== undefined) set.status = patch.status;
  if (patch.startDate !== undefined) Object.assign(set, startColumns(patch.startDate));
  if (patch.targetDate !== undefined) Object.assign(set, targetColumns(patch.targetDate));

  return db.transaction(async (tx) => {
    if (patch.descriptionBase !== undefined) {
      const [saved] = await tx
        .select({ name: projects.name, description: projects.description })
        .from(projects)
        .where(liveProjectById(id, scope))
        .for('no key update');
      if (saved) assertDescriptionBase(patch, saved.description, `“${saved.name}”`);
    }
    // Existence check and write are one statement, so a concurrent delete can't slip in between
    // a separate check and the update (which would otherwise return undefined instead of 404ing).
    const [row] = await tx.update(projects).set(set).where(liveProjectById(id, scope)).returning();
    if (!row) throw new NotFoundError(`Project ${id} not found`);
    // Checked on the merged row, so a patch changing only one side can't invert the range; the
    // throw rolls the update back.
    const project = presentDates(row);
    assertDateRange(project.startDate, project.targetDate);
    return project;
  });
}

/**
 * Moves a project to the trash. Its issues (trashed ones too) and recurring templates leave it —
 * through the history, so each issue's timeline says so, and with an event, so connectors hear —
 * and `trashedLinks` remembers them, with their milestones, for `restoreProject()`. Milestones,
 * comments, updates, favorites and initiative links stay on the project row, hidden with it.
 * Returns how many live issues left the project.
 */
export async function deleteProject(id: string, actor: Actor) {
  return db.transaction(async (tx) => {
    const [project] = await tx
      .select({ id: projects.id })
      .from(projects)
      .where(liveProjectById(id, actor))
      .for('update');
    if (!project) throw new NotFoundError(`Project ${id} not found`);

    const attached = await tx
      .select({ id: issues.id, milestoneId: issues.milestoneId, deletedAt: issues.deletedAt })
      .from(issues)
      .where(eq(issues.projectId, id));
    const recurring = await tx
      .select({ id: recurringIssues.id, milestoneId: recurringIssues.milestoneId })
      .from(recurringIssues)
      .where(eq(recurringIssues.projectId, id));

    for (const issue of attached) {
      const before = await snapshotIssue(tx, issue.id);
      await tx
        .update(issues)
        .set({ projectId: null, milestoneId: null, updatedAt: new Date() })
        .where(eq(issues.id, issue.id));
      await recordChanges(tx, issue.id, before, actor);
      // A trashed issue's connectors already heard it's gone.
      if (!issue.deletedAt) await notifyIssue(tx, { type: 'upsert', id: issue.id }, actor);
    }
    await tx
      .update(recurringIssues)
      .set({ projectId: null, milestoneId: null, updatedAt: new Date() })
      .where(eq(recurringIssues.projectId, id));

    const trashedLinks: ProjectTrashedLinks = {
      issues: attached.map(({ id, milestoneId }) => ({ id, milestoneId })),
      recurring,
    };
    await tx
      .update(projects)
      .set({ deletedAt: new Date(), trashedLinks })
      .where(eq(projects.id, id));
    return { unassignedIssues: attached.filter((i) => !i.deletedAt).length };
  });
}

/**
 * Takes a project out of the trash and puts back what it had: each remembered issue and recurring
 * template that still exists and hasn't been given another project meanwhile (one moved elsewhere
 * stays there), in its milestone if that still exists. Within the history's 5-minute window an
 * undo leaves no trace on the issues: the project change and its reversal cancel out.
 */
export async function restoreProject(id: string, actor: Actor) {
  await db.transaction(async (tx) => {
    const [project] = await tx
      .select({ deletedAt: projects.deletedAt, trashedLinks: projects.trashedLinks })
      .from(projects)
      .where(and(eq(projects.id, id), inWorkspace(projects, actor)))
      .for('update');
    if (!project) throw new NotFoundError(`Project ${id} not found`);
    if (!project.deletedAt) return;

    const links = project.trashedLinks ?? { issues: [], recurring: [] };
    const milestoneIds = new Set(
      (
        await tx
          .select({ id: projectMilestones.id })
          .from(projectMilestones)
          .where(eq(projectMilestones.projectId, id))
      ).map((m) => m.id),
    );
    const milestoneOf = (m: string | null) => (m && milestoneIds.has(m) ? m : null);

    await tx
      .update(projects)
      .set({ deletedAt: null, trashedLinks: null, updatedAt: new Date() })
      .where(eq(projects.id, id));

    for (const link of links.issues) {
      const [issue] = await tx
        .select({ projectId: issues.projectId, deletedAt: issues.deletedAt })
        .from(issues)
        .where(eq(issues.id, link.id));
      if (!issue || issue.projectId) continue;
      const before = await snapshotIssue(tx, link.id);
      await tx
        .update(issues)
        .set({ projectId: id, milestoneId: milestoneOf(link.milestoneId), updatedAt: new Date() })
        .where(eq(issues.id, link.id));
      await recordChanges(tx, link.id, before, actor);
      if (!issue.deletedAt) await notifyIssue(tx, { type: 'upsert', id: link.id }, actor);
    }
    for (const link of links.recurring) {
      await tx
        .update(recurringIssues)
        .set({ projectId: id, milestoneId: milestoneOf(link.milestoneId), updatedAt: new Date() })
        .where(and(eq(recurringIssues.id, link.id), isNull(recurringIssues.projectId)));
    }
  });
}

/** Projects in the trash, most recently deleted first, with when each will be deleted for good. */
export async function listDeletedProjects(scope: Scope) {
  const rows = await db
    .select({
      id: projects.id,
      name: projects.name,
      status: projects.status,
      deletedAt: projects.deletedAt,
    })
    .from(projects)
    .where(and(inWorkspace(projects, scope), isNotNull(projects.deletedAt)))
    .orderBy(desc(projects.deletedAt));
  return rows.map((row) => ({
    ...row,
    deletedAt: row.deletedAt!,
    purgeAt: purgeDate(row.deletedAt)!,
  }));
}

/**
 * Deletes a project for good, with its milestones, comments and updates (they cascade). Only from
 * the trash; its issues already left it when it was trashed.
 */
export async function purgeProject(id: string, scope: Scope) {
  const [purged] = await db
    .delete(projects)
    .where(and(eq(projects.id, id), inWorkspace(projects, scope), isNotNull(projects.deletedAt)))
    .returning({ id: projects.id });
  if (purged) return;
  await getProject(id, scope, { includeDeleted: true }); // unknown → not found
  throw new BadRequestError('Move the project to the trash before deleting it for good');
}

/** Empties projects that have been in any workspace's trash longer than `TRASH_RETENTION_DAYS`. */
export async function purgeDeletedProjectsEverywhere(now = new Date()) {
  const purged = await db
    .delete(projects)
    .where(lt(projects.deletedAt, new Date(now.getTime() - RETENTION_MS)))
    .returning({ id: projects.id });
  return purged.length;
}

/**
 * Every `started` project with its next action: the first of its unstarted/started, non-trashed
 * issues by `nextActionOrder`. Derived on every read, so completing one promotes the next. Each
 * next action carries `doneStateId` (its team's first completed state) so a client can complete it.
 */
export async function listNextActions(scope: Scope) {
  const started = await db
    .select({
      id: projects.id,
      name: projects.name,
      goal: projects.goal,
      targetDate: projects.targetDate,
      targetResolution: projects.targetResolution,
    })
    .from(projects)
    .where(and(eq(projects.status, 'started'), liveProject(scope)))
    .orderBy(sql`${projects.targetDate} asc nulls last`, asc(projects.name));
  if (!started.length) return [];

  const rows = await db
    .select({
      id: issues.id,
      projectId: issues.projectId,
      teamId: issues.teamId,
      teamKey: teams.key,
      number: issues.number,
      title: issues.title,
      priority: issues.priority,
      assigneeId: assignees.id,
      assigneeName: assignees.name,
      assigneeKind: assignees.kind,
      dueDate: issues.dueDate,
      targetDate: issues.targetDate,
      targetResolution: issues.targetResolution,
      stateId: workflowStates.id,
      stateName: workflowStates.name,
      stateType: workflowStates.type,
      milestoneName: projectMilestones.name,
      milestoneOrder: projectMilestones.sortOrder,
      milestoneCreatedAt: projectMilestones.createdAt,
    })
    .from(issues)
    .innerJoin(workflowStates, eq(issues.stateId, workflowStates.id))
    .innerJoin(teams, eq(issues.teamId, teams.id))
    .leftJoin(assignees, eq(issues.assigneeId, assignees.id))
    .leftJoin(projectMilestones, eq(issues.milestoneId, projectMilestones.id))
    .where(
      and(
        inArray(
          issues.projectId,
          started.map((p) => p.id),
        ),
        isNull(issues.deletedAt),
        inArray(workflowStates.type, ['backlog', 'unstarted', 'started']),
      ),
    );

  const byProject = new Map<string, typeof rows>();
  for (const row of rows) {
    const list = byProject.get(row.projectId!) ?? [];
    list.push(row);
    byProject.set(row.projectId!, list);
  }
  const today = todayISO();
  const picks = new Map(
    started.map((p) => {
      const open = byProject.get(p.id) ?? [];
      const active = open.flatMap((r) =>
        r.stateType === 'unstarted' || r.stateType === 'started'
          ? [{ ...r, stateType: r.stateType, target: tokenOf(r.targetDate, r.targetResolution) }]
          : [],
      );
      // An unstarted issue whose target period hasn't begun is parked until it does.
      const eligible = active.filter((r) => !isParked(r, today));
      return [
        p.id,
        {
          next: pickNextAction(eligible),
          eligible: eligible.length,
          backlog: open.length - active.length,
          parked: active.length - eligible.length,
        },
      ];
    }),
  );

  const teamIds = [...new Set([...picks.values()].flatMap((p) => (p.next ? [p.next.teamId] : [])))];
  const doneStates = teamIds.length
    ? await db
        .select({ id: workflowStates.id, teamId: workflowStates.teamId })
        .from(workflowStates)
        .where(and(inArray(workflowStates.teamId, teamIds), eq(workflowStates.type, 'completed')))
        .orderBy(asc(workflowStates.position))
    : [];
  const doneFor = new Map<string, string>();
  for (const s of doneStates) if (!doneFor.has(s.teamId)) doneFor.set(s.teamId, s.id);

  return started.map((project) => {
    const { next, eligible, backlog, parked } = picks.get(project.id)!;
    return {
      ...presentDates(project),
      eligible,
      backlog,
      parked,
      nextAction: next && {
        id: next.id,
        identifier: `${next.teamKey}-${next.number}`,
        title: next.title,
        priority: next.priority,
        assignee: next.assigneeId
          ? { id: next.assigneeId, name: next.assigneeName!, kind: next.assigneeKind! }
          : null,
        dueDate: next.dueDate,
        teamId: next.teamId,
        // Widened to any state type: clients put a just-completed issue in this shape optimistically.
        state: {
          id: next.stateId,
          name: next.stateName,
          type: next.stateType as (typeof workflowStates.$inferSelect)['type'],
        },
        milestone: next.milestoneName,
        doneStateId: doneFor.get(next.teamId) ?? null,
      },
    };
  });
}

/**
 * Quick-add from Next actions: an issue in the project that counts as a next action, so in an
 * unstarted state (else a started one) — the generic create would put it in Backlog. The team is
 * that of the project's newest issue, else the first team.
 */
export async function addProjectIssue({ projectId, title }: AddProjectIssueInput, actor: Actor) {
  await getProject(projectId, actor);
  const [newest] = await db
    .select({ teamId: issues.teamId })
    .from(issues)
    .where(and(eq(issues.projectId, projectId), isNull(issues.deletedAt)))
    .orderBy(desc(issues.createdAt))
    .limit(1);
  const teamId = newest?.teamId ?? (await listTeams(actor))[0]?.id;
  if (!teamId) throw new BadRequestError('No teams exist');

  const states = await db
    .select({ id: workflowStates.id, type: workflowStates.type })
    .from(workflowStates)
    .where(
      and(
        eq(workflowStates.teamId, teamId),
        inArray(workflowStates.type, ['unstarted', 'started']),
      ),
    )
    .orderBy(asc(workflowStates.position));
  const state = states.find((s) => s.type === 'unstarted') ?? states[0];
  if (!state) throw new BadRequestError('The team has no unstarted or started status');

  return createIssue({ teamId, title, projectId, stateId: state.id }, actor);
}
