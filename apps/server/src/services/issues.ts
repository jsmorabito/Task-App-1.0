import type { ExternalIssueInput } from '@task-app/connectors';
import { and, desc, eq, ilike, inArray, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema, type Executor } from '../db';
import { BadRequestError, NotFoundError } from './errors';
import { notifyIssue } from './events';
import { recordChanges, recordCreated, snapshotIssue } from './history';
import {
  createIssueInput,
  type CreateIssueInput,
  type ListIssuesInput,
  type PlaceIssuesInput,
  type UpdateIssueInput,
} from './schemas';
import { resolveState, resolveTeam } from './teams';

const {
  issues,
  labels,
  issueLabels,
  workflowStates,
  teams,
  comments,
  externalLinks,
  projectMilestones,
} = schema;

const listWith = {
  team: true,
  state: true,
  project: true,
  milestone: true,
  labels: { with: { label: true } },
} as const;

const detailWith = {
  ...listWith,
  parent: { with: { team: true } },
  children: { with: { team: true, state: true } },
  comments: true,
  history: true,
  links: true,
} as const;

/** Adds `identifier` (TSK-12) and flattens the label join rows. */
function present<
  T extends {
    number: number;
    team: { key: string };
    labels: { label: typeof labels.$inferSelect }[];
  },
>(row: T) {
  const { labels: joined, ...rest } = row;
  return {
    ...rest,
    identifier: `${row.team.key}-${row.number}`,
    labels: joined.map((l) => l.label),
  };
}

const IDENTIFIER = /^([A-Za-z][A-Za-z0-9]*)-(\d+)$/;

/** Accepts an issue uuid or an identifier like "TSK-12". */
async function resolveIssueId(ex: Executor, ref: string) {
  const match = IDENTIFIER.exec(ref);
  if (match) {
    const [row] = await ex
      .select({ id: issues.id })
      .from(issues)
      .innerJoin(teams, eq(teams.id, issues.teamId))
      .where(and(eq(teams.key, match[1]!.toUpperCase()), eq(issues.number, Number(match[2]))))
      .limit(1);
    if (!row) throw new NotFoundError(`Issue ${ref} not found`);
    return row.id;
  }
  if (!z.uuid().safeParse(ref).success) throw new NotFoundError(`Issue ${ref} not found`);
  const [row] = await ex.select({ id: issues.id }).from(issues).where(eq(issues.id, ref)).limit(1);
  if (!row) throw new NotFoundError(`Issue ${ref} not found`);
  return row.id;
}

/** `resolveIssueId` for other services: a uuid or identifier to the issue's uuid. */
export const resolveIssueRef = (ref: string) => resolveIssueId(db, ref);

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

export async function listIssues(filter: ListIssuesInput = {}) {
  const conditions: (SQL | undefined)[] = [];
  if (filter.teamId) conditions.push(eq(issues.teamId, filter.teamId));
  if (filter.teamKey) {
    conditions.push(
      inArray(
        issues.teamId,
        db.select({ id: teams.id }).from(teams).where(eq(teams.key, filter.teamKey.toUpperCase())),
      ),
    );
  }
  if (filter.status) {
    conditions.push(
      inArray(
        issues.stateId,
        db
          .select({ id: workflowStates.id })
          .from(workflowStates)
          .where(ilike(workflowStates.name, escapeLike(filter.status))),
      ),
    );
  }
  if (filter.stateType) {
    conditions.push(
      inArray(
        issues.stateId,
        db
          .select({ id: workflowStates.id })
          .from(workflowStates)
          .where(eq(workflowStates.type, filter.stateType)),
      ),
    );
  }
  if (filter.projectId) conditions.push(eq(issues.projectId, filter.projectId));
  if (filter.milestoneId) conditions.push(eq(issues.milestoneId, filter.milestoneId));
  if (filter.query) conditions.push(ilike(issues.title, `%${escapeLike(filter.query)}%`));

  const rows = await db.query.issues.findMany({
    where: and(...conditions),
    with: listWith,
    orderBy: [desc(issues.createdAt)],
    limit: filter.limit ?? 200,
  });
  return rows.map(present);
}

/** Issues by uuid, in list shape (for the inbox); missing ids are skipped. */
export async function getIssuesByIds(ids: string[]) {
  if (!ids.length) return [];
  const rows = await db.query.issues.findMany({ where: inArray(issues.id, ids), with: listWith });
  return rows.map(present);
}

/** Every issue, unpaginated — for connectors that mirror the whole list. */
export const listAllIssues = () => listIssues({ limit: 1_000_000 });

export async function getIssue(ref: string) {
  const id = await resolveIssueId(db, ref);
  const row = await db.query.issues.findFirst({ where: eq(issues.id, id), with: detailWith });
  if (!row) throw new NotFoundError(`Issue ${ref} not found`);
  return {
    ...present(row),
    parent: row.parent
      ? { ...row.parent, identifier: `${row.parent.team.key}-${row.parent.number}` }
      : null,
    children: row.children.map((c) => ({ ...c, identifier: `${c.team.key}-${c.number}` })),
    comments: row.comments.toSorted((a, b) => a.createdAt.getTime() - b.createdAt.getTime()),
    history: row.history.toSorted((a, b) => a.createdAt.getTime() - b.createdAt.getTime()),
  };
}

/**
 * An issue's milestone must be in the issue's project. Picking a milestone therefore decides the
 * project: returns it, or rejects a `projectId` that names a different one (`undefined` = not
 * specified; `null` = explicitly no project, which no milestone fits).
 */
export async function projectForMilestone(
  ex: Executor,
  milestoneId: string,
  projectId: string | null | undefined,
) {
  const [milestone] = await ex
    .select({ projectId: projectMilestones.projectId })
    .from(projectMilestones)
    .where(eq(projectMilestones.id, milestoneId));
  if (!milestone) throw new NotFoundError(`Milestone ${milestoneId} not found`);
  if (projectId !== undefined && projectId !== milestone.projectId) {
    throw new BadRequestError(
      `Milestone ${milestoneId} is not in project ${projectId ?? '(none)'}`,
    );
  }
  return milestone.projectId;
}

async function setIssueLabels(ex: Executor, issueId: string, teamId: string, names: string[]) {
  const unique = [...new Set(names.map((n) => n.trim()).filter(Boolean))];
  await ex.delete(issueLabels).where(eq(issueLabels.issueId, issueId));
  if (!unique.length) return;
  await ex
    .insert(labels)
    .values(unique.map((name) => ({ teamId, name })))
    .onConflictDoNothing();
  const rows = await ex
    .select({ id: labels.id })
    .from(labels)
    .where(and(eq(labels.teamId, teamId), inArray(labels.name, unique)));
  await ex.insert(issueLabels).values(rows.map((r) => ({ issueId, labelId: r.id })));
}

/** Exported so `services/recurring-issues.ts` can spawn an issue in its own transaction, atomically
 * with advancing the template's schedule. */
export async function createIssueTx(ex: Executor, input: CreateIssueInput, source: string) {
  const team = await resolveTeam(ex, input);
  const state = await resolveState(ex, team.id, input);
  const parentId = input.parentRef ? await resolveIssueId(ex, input.parentRef) : undefined;
  const projectId = input.milestoneId
    ? await projectForMilestone(ex, input.milestoneId, input.projectId)
    : input.projectId;

  const [counter] = await ex
    .update(teams)
    .set({ issueCounter: sql`${teams.issueCounter} + 1` })
    .where(eq(teams.id, team.id))
    .returning({ n: teams.issueCounter });

  const now = new Date();
  const [issue] = await ex
    .insert(issues)
    .values({
      teamId: team.id,
      number: counter!.n,
      title: input.title,
      description: input.description,
      stateId: state.id,
      priority: input.priority ?? 0,
      projectId,
      milestoneId: input.milestoneId,
      parentId,
      dueDate: input.dueDate,
      // Meaningless without a dueDate.
      dueTime: input.dueDate ? input.dueTime : undefined,
      estimate: input.estimate,
      completedAt: state.type === 'completed' ? now : null,
      canceledAt: state.type === 'canceled' ? now : null,
    })
    .returning();

  if (input.labels?.length) await setIssueLabels(ex, issue!.id, team.id, input.labels);
  await recordCreated(ex, issue!.id, source);
  await notifyIssue(ex, { type: 'upsert', id: issue!.id });
  return issue!;
}

/** `source` is who did it, for the activity history: 'user', 'mcp', or a connector id. */
export async function createIssue(input: CreateIssueInput, source = 'user') {
  const issue = await db.transaction((tx) => createIssueTx(tx, input, source));
  return getIssue(issue.id);
}

export async function updateIssue(ref: string, patch: UpdateIssueInput, source = 'user') {
  const id = await db.transaction(async (tx) => {
    const issueId = await resolveIssueId(tx, ref);
    const [current] = await tx.select().from(issues).where(eq(issues.id, issueId));
    const before = await snapshotIssue(tx, issueId);

    const set: Partial<typeof issues.$inferInsert> = { updatedAt: new Date() };
    if (patch.title !== undefined) set.title = patch.title;
    if (patch.description !== undefined) set.description = patch.description;
    if (patch.priority !== undefined) set.priority = patch.priority;
    if (patch.projectId !== undefined) set.projectId = patch.projectId;
    if (patch.milestoneId) {
      set.projectId = await projectForMilestone(tx, patch.milestoneId, patch.projectId);
      set.milestoneId = patch.milestoneId;
    } else if (patch.milestoneId === null) {
      set.milestoneId = null;
    } else if (patch.projectId !== undefined && patch.projectId !== current!.projectId) {
      // Moved to another project (or none): the old project's milestone no longer applies.
      set.milestoneId = null;
    }
    if (patch.dueDate !== undefined) {
      set.dueDate = patch.dueDate;
      // Rescheduled outside the week board: drop to the bottom of the new day rather than
      // carrying a position that only meant something in the old column.
      if (patch.dueDate !== current!.dueDate) set.sortOrder = 0;
      // A time only means something alongside a date.
      if (patch.dueDate === null) set.dueTime = null;
    }
    if (patch.dueTime !== undefined) {
      const dueDateAfter = patch.dueDate !== undefined ? patch.dueDate : current!.dueDate;
      if (patch.dueTime !== null && !dueDateAfter) {
        throw new BadRequestError('Set a due date before a due time');
      }
      set.dueTime = patch.dueTime;
    }
    if (patch.estimate !== undefined) set.estimate = patch.estimate;

    if (patch.stateId || patch.state) {
      const state = await resolveState(tx, current!.teamId, patch);
      if (state.id !== current!.stateId) {
        const now = new Date();
        set.stateId = state.id;
        set.completedAt = state.type === 'completed' ? now : null;
        set.canceledAt = state.type === 'canceled' ? now : null;
      }
    }

    await tx.update(issues).set(set).where(eq(issues.id, issueId));
    if (patch.labels) await setIssueLabels(tx, issueId, current!.teamId, patch.labels);
    await recordChanges(tx, issueId, before, source);
    await notifyIssue(tx, { type: 'upsert', id: issueId });
    return issueId;
  });
  return getIssue(id);
}

/**
 * Week-board drop: makes `ids` the day column for `dueDate`, in that order. Writes only the rows
 * that actually change (so a no-op drop is silent), all in one transaction.
 */
export async function placeIssues({ dueDate, ids }: PlaceIssuesInput) {
  await db.transaction(async (tx) => {
    const rows = await tx
      .select({ id: issues.id, dueDate: issues.dueDate, sortOrder: issues.sortOrder })
      .from(issues)
      .where(inArray(issues.id, ids));
    const byId = new Map(rows.map((r) => [r.id, r]));

    for (const [i, id] of ids.entries()) {
      const row = byId.get(id);
      if (!row) throw new NotFoundError(`Issue ${id} not found`);
      const sortOrder = i + 1;
      if (row.sortOrder === sortOrder && row.dueDate === dueDate) continue;
      const before = row.dueDate === dueDate ? null : await snapshotIssue(tx, id);
      await tx
        .update(issues)
        // Moved to Unscheduled (dueDate cleared): a time no longer means anything either.
        .set({
          dueDate,
          ...(dueDate === null && { dueTime: null }),
          sortOrder,
          updatedAt: new Date(),
        })
        .where(eq(issues.id, id));
      if (before) await recordChanges(tx, id, before, 'user');
      await notifyIssue(tx, { type: 'upsert', id });
    }
  });
}

export async function deleteIssue(ref: string) {
  const id = await resolveIssueId(db, ref);
  await db.delete(issues).where(eq(issues.id, id));
  await notifyIssue(db, { type: 'deleted', id });
}

export async function addComment(ref: string, body: string, source = 'user') {
  const issueId = await resolveIssueId(db, ref);
  const [comment] = await db.insert(comments).values({ issueId, body, source }).returning();
  return comment!;
}

/**
 * Connector entry point. First sight of (source, externalId) creates an issue; after that only
 * title/description/url are refreshed — status, priority, etc. you set in the app are never
 * overwritten by a re-sync.
 */
export async function upsertFromExternal(source: string, input: ExternalIssueInput) {
  const create = createIssueInput.parse({
    teamKey: input.teamKey,
    title: input.title,
    description: input.description,
    priority: input.priority,
    dueDate: input.dueDate,
    labels: input.labels,
  });

  return db.transaction(async (tx) => {
    const [link] = await tx
      .select()
      .from(externalLinks)
      .where(and(eq(externalLinks.source, source), eq(externalLinks.externalId, input.externalId)));

    if (link) {
      const before = await snapshotIssue(tx, link.issueId);
      await tx
        .update(issues)
        .set({
          title: create.title,
          ...(create.description !== undefined && { description: create.description }),
          updatedAt: new Date(),
        })
        .where(eq(issues.id, link.issueId));
      if (input.url || input.metadata) {
        await tx
          .update(externalLinks)
          .set({ url: input.url ?? link.url, metadata: input.metadata ?? link.metadata })
          .where(eq(externalLinks.id, link.id));
      }
      await recordChanges(tx, link.issueId, before, source);
      await notifyIssue(tx, { type: 'upsert', id: link.issueId });
      return { identifier: await identifierFor(tx, link.issueId), created: false };
    }

    const issue = await createIssueTx(tx, create, source);
    await tx.insert(externalLinks).values({
      issueId: issue.id,
      source,
      externalId: input.externalId,
      url: input.url,
      metadata: input.metadata,
    });
    return { identifier: await identifierFor(tx, issue.id), created: true };
  });
}

async function identifierFor(ex: Executor, issueId: string) {
  const [row] = await ex
    .select({ key: teams.key, number: issues.number })
    .from(issues)
    .innerJoin(teams, eq(teams.id, issues.teamId))
    .where(eq(issues.id, issueId));
  if (!row) throw new BadRequestError('Issue vanished mid-transaction');
  return `${row.key}-${row.number}`;
}
