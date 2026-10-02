import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { db, schema } from '../db';
import { BadRequestError, NotFoundError } from './errors';
import { notifyIssue } from './events';
import { createIssue } from './issues';
import { pickNextAction } from './next-actions-order';
import type {
  AddProjectIssueInput,
  CreateProjectInput,
  ListProjectsInput,
  UpdateProjectInput,
} from './schemas';
import { listTeams } from './teams';

const { projects, issues, workflowStates, teams, projectMilestones } = schema;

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
  const [project] = await db
    .insert(projects)
    .values({ ...input, goal: input.goal || null })
    .returning();
  return project!;
}

export async function updateProject(id: string, patch: UpdateProjectInput) {
  const set: Partial<typeof projects.$inferInsert> = { updatedAt: new Date() };
  if (patch.name !== undefined) set.name = patch.name;
  if (patch.description !== undefined) set.description = patch.description;
  if (patch.goal !== undefined) set.goal = patch.goal || null;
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

/**
 * Every `started` project with its next action: the first of its unstarted/started, non-trashed
 * issues by `nextActionOrder`. Derived on every read, so completing one promotes the next. Each
 * next action carries `doneStateId` (its team's first completed state) so a client can complete it.
 */
export async function listNextActions() {
  const started = await db
    .select({
      id: projects.id,
      name: projects.name,
      goal: projects.goal,
      targetDate: projects.targetDate,
    })
    .from(projects)
    .where(eq(projects.status, 'started'))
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
      dueDate: issues.dueDate,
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
  const picks = new Map(
    started.map((p) => {
      const open = byProject.get(p.id) ?? [];
      const eligible = open.flatMap((r) =>
        r.stateType === 'unstarted' || r.stateType === 'started'
          ? [{ ...r, stateType: r.stateType }]
          : [],
      );
      return [
        p.id,
        {
          next: pickNextAction(eligible),
          eligible: eligible.length,
          backlog: open.length - eligible.length,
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
    const { next, eligible, backlog } = picks.get(project.id)!;
    return {
      ...project,
      eligible,
      backlog,
      nextAction: next && {
        id: next.id,
        identifier: `${next.teamKey}-${next.number}`,
        title: next.title,
        priority: next.priority,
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
export async function addProjectIssue({ projectId, title }: AddProjectIssueInput, source = 'user') {
  await getProject(projectId);
  const [newest] = await db
    .select({ teamId: issues.teamId })
    .from(issues)
    .where(and(eq(issues.projectId, projectId), isNull(issues.deletedAt)))
    .orderBy(desc(issues.createdAt))
    .limit(1);
  const teamId = newest?.teamId ?? (await listTeams())[0]?.id;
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

  return createIssue({ teamId, title, projectId, stateId: state.id }, source);
}
