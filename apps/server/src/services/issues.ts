import type { ExternalIssueInput } from '@task-app/connectors';
import {
  and,
  asc,
  desc,
  eq,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lt,
  notInArray,
  sql,
  type SQL,
} from 'drizzle-orm';
import { fuzzyResolution, isFuzzyToken, type Resolution } from '@task-app/shared/fuzzy-date';
import { z } from 'zod';
import { db, schema, type Executor } from '../db';
import { credit, type Actor } from './actor';
import { resolveAssignee } from './assignees';
import { BadRequestError, NotFoundError } from './errors';
import { notifyIssue } from './events';
import { listRelations, openBlocks } from './relations';
import { presentDates, targetColumns } from './fuzzy-columns';
import {
  recordChanges,
  recordCreated,
  recordDeleted,
  recordRestored,
  snapshotIssue,
} from './history';
import { labelIdsFor } from './labels';
import { withPeople } from './people';
import { assertLiveProject } from './live-projects';
import { runTriageRules, type RuleRun } from './triage-rules';
import { pendingReminder } from './reminders';
import type { Scope, Viewer } from './scope';
import { inWorkspace, ofWorkspaceProject } from './scoped';
import { isOwnSource } from './sources';
import {
  beforeTheRule,
  insertComment,
  isSubscribed,
  subscribeAssignee,
  subscribeCreator,
} from './subscriptions';
import {
  createIssueInput,
  type CreateIssueInput,
  type ListIssuesInput,
  type PlaceIssuesInput,
  type UpdateIssueInput,
} from './schemas';
import { assertDescriptionBase, type WithDescriptionBase } from './description-base';
import { resolveState, resolveTeam, teamSubtreeIds } from './teams';
import { ownerUser } from './users';

const {
  issues,
  labels,
  projects,
  issueLabels,
  workflowStates,
  teams,
  comments,
  externalLinks,
  projectMilestones,
  issueHistory,
} = schema;

// The assignee's picture is left out: it can be KBs, and every list row would carry a copy.
const assigneeCols = { columns: { image: false } } as const;

const listWith = {
  team: true,
  state: true,
  assignee: assigneeCols,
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
  resources: true,
} as const;

/** Adds `identifier` (TSK-12) and flattens the label join rows. */
function present<
  T extends {
    number: number;
    team: { key: string };
    labels: { label: typeof labels.$inferSelect }[];
    targetDate: string | null;
    targetResolution: Resolution;
    project: typeof projects.$inferSelect | null;
  },
>(row: T) {
  const { labels: joined, ...rest } = row;
  return {
    ...presentDates(rest),
    project: rest.project && presentDates(rest.project),
    identifier: `${row.team.key}-${row.number}`,
    labels: joined.map((l) => l.label),
  };
}

const IDENTIFIER = /^([A-Za-z][A-Za-z0-9]*)-(\d+)$/;

/** How long an issue stays in the trash before `purgeDeletedIssuesEverywhere()` deletes it for good. */
export const TRASH_RETENTION_DAYS = 30;
export const RETENTION_MS = TRASH_RETENTION_DAYS * 86_400_000;

/** When an issue in the trash will be deleted for good; null for one that isn't in it. */
export const purgeDate = (deletedAt: Date | null) =>
  deletedAt && new Date(deletedAt.getTime() + RETENTION_MS);

/**
 * Accepts an issue uuid or an identifier like "TSK-12". An issue in the trash is not found (so it
 * can't be edited, commented on or used as a parent) unless `includeDeleted`.
 */
async function resolveIssueId(
  ex: Executor,
  ref: string,
  scope: Scope,
  { includeDeleted = false } = {},
) {
  const match = IDENTIFIER.exec(ref);
  let row: { id: string; deletedAt: Date | null } | undefined;
  if (match) {
    [row] = await ex
      .select({ id: issues.id, deletedAt: issues.deletedAt })
      .from(issues)
      .innerJoin(teams, eq(teams.id, issues.teamId))
      .where(
        and(
          inWorkspace(teams, scope),
          eq(teams.key, match[1]!.toUpperCase()),
          eq(issues.number, Number(match[2])),
        ),
      )
      .limit(1);
  } else if (z.uuid().safeParse(ref).success) {
    [row] = await ex
      .select({ id: issues.id, deletedAt: issues.deletedAt })
      .from(issues)
      .where(and(eq(issues.id, ref), inWorkspace(issues, scope)))
      .limit(1);
  }
  // An identifier the issue had before it moved to another team (see `moveToTeam`).
  if (!row && match) {
    row = await formerlyIdentified(ex, `${match[1]!.toUpperCase()}-${match[2]}`, scope);
  }
  if (!row) throw new NotFoundError(`Issue ${ref} not found`);
  if (row.deletedAt && !includeDeleted) throw new NotFoundError(`Issue ${ref} is in the trash`);
  return row.id;
}

/** The issue that was `identifier` until a team move; the newest move wins if two ever did. */
async function formerlyIdentified(ex: Executor, identifier: string, scope: Scope) {
  const [row] = await ex
    .select({ id: issues.id, deletedAt: issues.deletedAt })
    .from(issueHistory)
    .innerJoin(issues, eq(issues.id, issueHistory.issueId))
    .where(
      and(
        inWorkspace(issues, scope),
        eq(issueHistory.field, 'team'),
        sql`${issueHistory.from}->>'identifier' = ${identifier}`,
      ),
    )
    .orderBy(desc(issueHistory.createdAt))
    .limit(1);
  return row;
}

/** `resolveIssueId` for other services: a uuid or identifier to the issue's uuid. */
export const resolveIssueRef = (ref: string, scope: Scope) => resolveIssueId(db, ref, scope);

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/** The viewer is whose "me" an `assignee` filter means. */
export async function listIssues(filter: ListIssuesInput, who: Viewer) {
  const conditions: (SQL | undefined)[] = [inWorkspace(issues, who), isNull(issues.deletedAt)];
  if (filter.teamId || filter.teamKey) {
    // Like Linear, a parent team's view includes its sub-teams' issues unless asked not to.
    const teamIds =
      filter.includeSubTeams === false
        ? (await teamSubtreeIds(db, filter, who)).slice(0, 1)
        : await teamSubtreeIds(db, filter, who);
    conditions.push(teamIds.length ? inArray(issues.teamId, teamIds) : sql`false`);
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
  } else if (!filter.includeTriage && !filter.status) {
    // Triage is outside the workflow: its issues wait on the Triage pages (services/triage.ts).
    conditions.push(
      notInArray(
        issues.stateId,
        db
          .select({ id: workflowStates.id })
          .from(workflowStates)
          .where(eq(workflowStates.type, 'triage')),
      ),
    );
  }
  if (filter.assignee) {
    conditions.push(
      filter.assignee.toLowerCase() === 'none'
        ? isNull(issues.assigneeId)
        : eq(
            issues.assigneeId,
            // Someone without access still holds issues, which is why one would look.
            (await resolveAssignee(db, filter.assignee, who, {
              create: false,
              inactive: true,
            }))!,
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

/** `listIssues` plus each row's open blocking relations, for the web list's blocked / blocking chips. */
export async function listIssuesWithBlocks(filter: ListIssuesInput, who: Viewer) {
  return withBlocks(await listIssues(filter, who));
}

/** Adds the open blocking relations to list rows. */
export async function withBlocks<T extends { id: string }>(rows: T[]) {
  const blocks = await openBlocks(
    db,
    rows.map((r) => r.id),
  );
  return rows.map((row) => ({
    ...row,
    blockedBy: blocks.get(row.id)?.blockedBy ?? [],
    blocking: blocks.get(row.id)?.blocking ?? [],
  }));
}

/** Issues by uuid, in list shape (for the inbox); missing ids are skipped. */
export async function getIssuesByIds(ids: string[], scope: Scope) {
  if (!ids.length) return [];
  const rows = await db.query.issues.findMany({
    where: and(inArray(issues.id, ids), inWorkspace(issues, scope), isNull(issues.deletedAt)),
    with: listWith,
  });
  return rows.map(present);
}

/** Every issue, unpaginated — for connectors that mirror the whole list. */
export const listAllIssues = ({ workspaceId }: Scope, { includeTriage = false } = {}) =>
  listIssues({ limit: 1_000_000, includeTriage }, { workspaceId, userId: null });

/** `includeDeleted`: also an issue in the trash (the web's issue page shows it with a Restore). */
/** The full record. `reminder` and `subscribed` are the viewer's own. */
export async function getIssue(ref: string, scope: Viewer, { includeDeleted = false } = {}) {
  const id = await resolveIssueId(db, ref, scope, { includeDeleted });
  const row = await db.query.issues.findFirst({ where: eq(issues.id, id), with: detailWith });
  if (!row) throw new NotFoundError(`Issue ${ref} not found`);
  // Issues from before the history was kept have no `created` row: the owner made them.
  const history = row.history.some((h) => h.field === 'created')
    ? row.history
    : [
        {
          id: row.id,
          issueId: row.id,
          field: 'created',
          from: null,
          to: null,
          source: 'user',
          userId: (await ownerUser(scope)).id,
          createdAt: row.createdAt,
        },
        ...row.history,
      ];
  const [reminder, subscribed, relations, changes, comments] = await Promise.all([
    pendingReminder(db, row.id, scope),
    isSubscribed(db, row.id, scope),
    listRelations(db, row.id),
    withPeople(db, history, scope),
    withPeople(db, row.comments, scope),
  ]);
  // A trashed parent or sub-issue keeps its link (restoring it brings the link back) but is hidden.
  return {
    ...present(row),
    parent:
      row.parent && !row.parent.deletedAt
        ? { ...row.parent, identifier: `${row.parent.team.key}-${row.parent.number}` }
        : null,
    children: row.children
      .filter((c) => !c.deletedAt)
      .map((c) => ({ ...c, identifier: `${c.team.key}-${c.number}` })),
    comments: comments.toSorted((a, b) => a.createdAt.getTime() - b.createdAt.getTime()),
    history: changes.toSorted((a, b) => a.createdAt.getTime() - b.createdAt.getTime()),
    resources: row.resources.toSorted((a, b) => a.createdAt.getTime() - b.createdAt.getTime()),
    purgeAt: purgeDate(row.deletedAt),
    reminder,
    subscribed,
    relations,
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
  scope: Scope,
) {
  const [milestone] = await ex
    .select({ projectId: projectMilestones.projectId })
    .from(projectMilestones)
    .where(
      and(
        eq(projectMilestones.id, milestoneId),
        ofWorkspaceProject(projectMilestones.projectId, scope),
      ),
    );
  if (!milestone) throw new NotFoundError(`Milestone ${milestoneId} not found`);
  if (projectId !== undefined && projectId !== milestone.projectId) {
    throw new BadRequestError(
      `Milestone ${milestoneId} is not in project ${projectId ?? '(none)'}`,
    );
  }
  await assertLiveProject(ex, milestone.projectId, scope);
  return milestone.projectId;
}

/** The project an issue (or recurring template) gets from its `milestoneId`/`projectId` input. */
export async function projectFor(
  ex: Executor,
  input: { milestoneId?: string | null; projectId?: string | null },
  scope: Scope,
) {
  if (input.milestoneId) return projectForMilestone(ex, input.milestoneId, input.projectId, scope);
  if (input.projectId) await assertLiveProject(ex, input.projectId, scope);
  return input.projectId;
}

/** Sources whose label input is refused if it names a label group; a connector's (Obsidian's) is
 * applied without it instead, so one bad name doesn't block the rest of a note's sync. */
const strictLabels = (source: string) =>
  source === 'user' || source === 'mcp' || source === 'agent-chat';

async function setIssueLabels(
  ex: Executor,
  issueId: string,
  teamId: string,
  names: string[],
  groups: 'refuse' | 'skip',
  scope: Scope,
) {
  const ids = await labelIdsFor(ex, teamId, names, scope, { groups });
  // Only the difference, so a label that stays keeps when it was applied.
  await ex
    .delete(issueLabels)
    .where(
      ids.length
        ? and(eq(issueLabels.issueId, issueId), notInArray(issueLabels.labelId, ids))
        : eq(issueLabels.issueId, issueId),
    );
  if (ids.length) {
    await ex
      .insert(issueLabels)
      .values(ids.map((labelId) => ({ issueId, labelId })))
      .onConflictDoNothing();
  }
}

/** Exported so `services/recurring-issues.ts` can spawn an issue in its own transaction, atomically
 * with advancing the template's schedule. */
export async function createIssueTx(
  ex: Executor,
  input: CreateIssueInput,
  actor: Actor,
  run?: RuleRun,
) {
  const team = await resolveTeam(ex, input, actor);
  const state = await initialState(ex, team, input, actor.source);
  const parentId = input.parentRef ? await resolveIssueId(ex, input.parentRef, actor) : undefined;
  const projectId = await projectFor(ex, input, actor);

  const [counter] = await ex
    .update(teams)
    .set({ issueCounter: sql`${teams.issueCounter} + 1` })
    .where(eq(teams.id, team.id))
    .returning({ n: teams.issueCounter });

  const now = new Date();
  const [issue] = await ex
    .insert(issues)
    .values({
      workspaceId: actor.workspaceId,
      teamId: team.id,
      number: counter!.n,
      title: input.title,
      description: input.description,
      stateId: state.id,
      priority: input.priority ?? 0,
      assigneeId: input.assignee ? await resolveAssignee(ex, input.assignee, actor) : null,
      projectId,
      milestoneId: input.milestoneId,
      parentId,
      dueDate: input.dueDate,
      // Meaningless without a dueDate.
      dueTime: input.dueDate ? input.dueTime : undefined,
      ...issueTarget(input.targetDate ?? null),
      estimate: input.estimate,
      completedAt: state.type === 'completed' ? now : null,
      canceledAt: state.type === 'canceled' ? now : null,
    })
    .returning();

  if (input.labels?.length) {
    await setIssueLabels(
      ex,
      issue!.id,
      team.id,
      input.labels,
      strictLabels(actor.source) ? 'refuse' : 'skip',
      actor,
    );
  }
  await recordCreated(ex, issue!.id, actor);
  await subscribeCreator(ex, issue!.id, actor);
  if (issue!.assigneeId) await subscribeAssignee(ex, issue!.id, issue!.assigneeId, null);
  await notifyIssue(ex, { type: 'upsert', id: issue!.id }, actor);
  // Created in triage: the queue's rules run now, before anyone sees it there.
  if (state.type === 'triage') {
    await runTriageRules(ex, issue!.id, run ?? { visited: new Set() }, actor);
    const [after] = await ex.select().from(issues).where(eq(issues.id, issue!.id));
    return after!;
  }
  return issue!;
}

/**
 * A new issue's status: the one given; else the team's Triage when it has triage on and the issue
 * comes from outside (a non-own source) or from a Triage view; else the team's default.
 *
 * The intake team (workspace triage) only takes new issues while it is on, and they always start in
 * its Triage: an explicit key there (`teamKey: 'IN'`) must not file an issue, already canceled, in a
 * team no list shows.
 */
async function initialState(
  ex: Executor,
  team: { id: string; kind: 'team' | 'intake' },
  input: CreateIssueInput,
  source: string,
) {
  const intake = team.kind === 'intake';
  if (intake || (!input.stateId && !input.state && (input.triage || !isOwnSource(source)))) {
    const [triage] = await ex
      .select()
      .from(workflowStates)
      .where(and(eq(workflowStates.teamId, team.id), eq(workflowStates.type, 'triage')));
    if (intake && !triage) throw new BadRequestError('Workspace triage is off: pick a team');
    if (intake || triage) return triage!;
  }
  return resolveState(ex, team.id, input);
}

/** Resolves a new parent for `issueId`; refuses itself and any of its own descendants. */
async function parentFor(ex: Executor, issueId: string, ref: string, scope: Scope) {
  const parentId = await resolveIssueId(ex, ref, scope);
  for (let id: string | null = parentId, hops = 0; id && hops < 100; hops++) {
    if (id === issueId) throw new BadRequestError('An issue cannot be a sub-issue of itself');
    const [row] = await ex
      .select({ parentId: issues.parentId })
      .from(issues)
      .where(eq(issues.id, id));
    id = row?.parentId ?? null;
  }
  return parentId;
}

/**
 * An issue's target columns. Checked here as well as in the zod schema, since connectors call the
 * service directly: a day is what `dueDate` is for.
 */
function issueTarget(token: string | null) {
  if (token && !isFuzzyToken(token)) throw new BadRequestError(`Invalid target date: ${token}`);
  if (token && fuzzyResolution(token) === 'day') {
    throw new BadRequestError('An issue target is a month, quarter, half-year or year, not a day');
  }
  return targetColumns(token);
}

export async function createIssue(input: CreateIssueInput, actor: Actor) {
  const issue = await db.transaction((tx) => createIssueTx(tx, input, actor));
  return getIssue(issue.id, actor);
}

export async function updateIssue(
  ref: string,
  patch: WithDescriptionBase<UpdateIssueInput>,
  actor: Actor,
) {
  const id = await db.transaction((tx) => updateIssueTx(tx, ref, patch, actor));
  return getIssue(id, actor);
}

/** `updateIssue` inside a caller's transaction (marking a duplicate cancels it); returns its id. */
export async function updateIssueTx(
  tx: Executor,
  ref: string,
  patch: WithDescriptionBase<UpdateIssueInput>,
  actor: Actor,
  run?: RuleRun,
) {
  const issueId = await resolveIssueId(tx, ref, actor);
  // Locked, so two saves of one description can't both pass the check below. Not `for update`: that also
  // waits for whoever is adding a comment or relation to the issue, and two who do both would deadlock.
  const [current] = await tx
    .select()
    .from(issues)
    .where(eq(issues.id, issueId))
    .for('no key update');
  assertDescriptionBase(patch, current!.description, `“${current!.title}”`);
  const before = await snapshotIssue(tx, issueId);

  const set: Partial<typeof issues.$inferInsert> = { updatedAt: new Date() };
  if (patch.title !== undefined) set.title = patch.title;
  if (patch.description !== undefined) set.description = patch.description;
  if (patch.priority !== undefined) set.priority = patch.priority;
  if (patch.assignee !== undefined)
    set.assigneeId = await resolveAssignee(tx, patch.assignee, actor);
  if (patch.projectId !== undefined)
    set.projectId = await projectFor(tx, { ...patch, milestoneId: undefined }, actor);
  if (patch.milestoneId) {
    set.projectId = await projectForMilestone(tx, patch.milestoneId, patch.projectId, actor);
    set.milestoneId = patch.milestoneId;
  } else if (patch.milestoneId === null) {
    set.milestoneId = null;
  } else if (patch.projectId !== undefined && patch.projectId !== current!.projectId) {
    // Moved to another project (or none): the old project's milestone no longer applies.
    set.milestoneId = null;
  }
  if (patch.parentRef !== undefined) {
    set.parentId =
      patch.parentRef === null ? null : await parentFor(tx, issueId, patch.parentRef, actor);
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
  if (patch.targetDate !== undefined) Object.assign(set, issueTarget(patch.targetDate));
  if (patch.estimate !== undefined) set.estimate = patch.estimate;

  let teamId = current!.teamId;
  let state: typeof workflowStates.$inferSelect | undefined;
  // Only a team move's own mapping (Done → the new team's Done) keeps when it was completed; a
  // status picked by hand restamps it, even between two states of one type.
  let mapped = false;
  if (patch.teamId || patch.teamKey) {
    const move = await moveToTeam(tx, current!, patch, actor);
    if (move) {
      Object.assign(set, move.set);
      teamId = move.set.teamId;
      state = move.state;
      mapped = true;
    }
  }
  if (patch.stateId || patch.state) {
    state = await resolveState(tx, teamId, patch);
    mapped = false;
  }
  if (state && state.id !== current!.stateId) {
    set.stateId = state.id;
    // Leaving triage ends a snooze.
    if (state.type !== 'triage')
      Object.assign(set, { triageSnoozedUntil: null, triageSnoozedAt: null });
    if (!mapped || state.type !== before.status.type) {
      const now = new Date();
      set.completedAt = state.type === 'completed' ? now : null;
      set.canceledAt = state.type === 'canceled' ? now : null;
    }
  }

  await tx.update(issues).set(set).where(eq(issues.id, issueId));
  if (patch.labels) {
    const groups = strictLabels(actor.source) ? 'refuse' : 'skip';
    await setIssueLabels(tx, issueId, teamId, patch.labels, groups, actor);
  }
  // Moved: the same names, as the new team's labels (`labelIdsFor` reuses or copies them). A
  // name that is a group there is dropped rather than blocking the move.
  else if (teamId !== current!.teamId) {
    await setIssueLabels(tx, issueId, teamId, before.labels, 'skip', actor);
  }
  if (set.assigneeId && set.assigneeId !== current!.assigneeId) {
    const since = actor.source === 'triage-rule' ? beforeTheRule(issueId) : new Date();
    await subscribeAssignee(tx, issueId, set.assigneeId, since);
  }
  await recordChanges(tx, issueId, before, actor);
  await notifyIssue(tx, { type: 'upsert', id: issueId }, actor);
  // Entered triage (a status picked, a move or route into a team's triage): its rules run. Edits to
  // an issue already in that queue don't.
  if (state?.type === 'triage' && (before.status.type !== 'triage' || teamId !== current!.teamId)) {
    await runTriageRules(tx, issueId, run ?? { visited: new Set() }, actor);
  }
  return issueId;
}

/**
 * The columns a move to `patch`'s team changes, and the status the issue lands in there (same name,
 * else the first of the same type, else the team's default), or null if it's already in that team.
 * Like Linear, the issue takes the team's next number: issue numbers are per team. The cycle is
 * dropped (cycles are per team); project, milestone, parent and sub-issues stay.
 */
async function moveToTeam(
  tx: Executor,
  current: typeof issues.$inferSelect,
  patch: { teamId?: string; teamKey?: string },
  scope: Scope,
) {
  const team = await resolveTeam(tx, patch, scope);
  if (team.id === current.teamId) return null;
  if (team.kind === 'intake') {
    throw new BadRequestError("Issues can't be moved into the workspace triage");
  }

  const [from] = await tx
    .select()
    .from(workflowStates)
    .where(eq(workflowStates.id, current.stateId));
  const states = await tx
    .select()
    .from(workflowStates)
    .where(eq(workflowStates.teamId, team.id))
    .orderBy(asc(workflowStates.position));
  const state =
    states.find((s) => s.name.toLowerCase() === from!.name.toLowerCase()) ??
    states.find((s) => s.type === from!.type) ??
    (await resolveState(tx, team.id, {}));

  const [counter] = await tx
    .update(teams)
    .set({ issueCounter: sql`${teams.issueCounter} + 1` })
    .where(eq(teams.id, team.id))
    .returning({ n: teams.issueCounter });

  return {
    set: { teamId: team.id, number: counter!.n, cycleId: null },
    state,
  };
}

/**
 * Week-board drop: makes `ids` the day column for `dueDate`, in that order. Writes only the rows
 * that actually change (so a no-op drop is silent), all in one transaction.
 */
export async function placeIssues({ dueDate, ids }: PlaceIssuesInput, actor: Actor) {
  await db.transaction(async (tx) => {
    const rows = await tx
      .select({ id: issues.id, dueDate: issues.dueDate, sortOrder: issues.sortOrder })
      .from(issues)
      .where(and(inArray(issues.id, ids), inWorkspace(issues, actor), isNull(issues.deletedAt)));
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
      if (before) await recordChanges(tx, id, before, actor);
      await notifyIssue(tx, { type: 'upsert', id }, actor);
    }
  });
}

/**
 * Moves an issue to the trash. Everything else treats it as gone — lists, the inbox, the week
 * board, the calendar feed, progress counts, connectors (the 'deleted' event moves its Obsidian
 * note to the vault's .trash) — but its comments, history and links are kept for `restoreIssue()`.
 */
export async function deleteIssue(ref: string, actor: Actor) {
  await db.transaction(async (tx) => {
    const id = await resolveIssueId(tx, ref, actor);
    const now = new Date();
    await tx.update(issues).set({ deletedAt: now }).where(eq(issues.id, id));
    await recordDeleted(tx, id, actor, now);
    await notifyIssue(tx, { type: 'deleted', id }, actor);
  });
}

/** Takes an issue out of the trash, as it was (a no-op for one that isn't in it). */
export async function restoreIssue(ref: string, actor: Actor) {
  const id = await db.transaction(async (tx) => {
    const issueId = await resolveIssueId(tx, ref, actor, { includeDeleted: true });
    const [restored] = await tx
      .update(issues)
      .set({ deletedAt: null })
      .where(and(eq(issues.id, issueId), isNotNull(issues.deletedAt)))
      .returning({ id: issues.id });
    if (restored) {
      await recordRestored(tx, issueId, actor);
      // An upsert, so connectors re-create what the delete removed (e.g. the Obsidian note).
      await notifyIssue(tx, { type: 'upsert', id: issueId }, actor);
    }
    return issueId;
  });
  return getIssue(id, actor);
}

/** The trash, most recently deleted first, with when each issue will be deleted for good. */
export async function listDeletedIssues(scope: Scope) {
  const rows = await db.query.issues.findMany({
    where: and(inWorkspace(issues, scope), isNotNull(issues.deletedAt)),
    with: listWith,
    orderBy: [desc(issues.deletedAt)],
  });
  return rows.map((row) => ({
    ...present(row),
    deletedAt: row.deletedAt!,
    purgeAt: purgeDate(row.deletedAt)!,
  }));
}

/** Deletes an issue for good. Only from the trash, so nothing is ever one click from gone. */
export async function purgeIssue(ref: string, scope: Scope) {
  const id = await resolveIssueId(db, ref, scope, { includeDeleted: true });
  const [purged] = await db
    .delete(issues)
    .where(and(eq(issues.id, id), isNotNull(issues.deletedAt)))
    .returning({ id: issues.id });
  if (!purged) throw new BadRequestError(`Move ${ref} to the trash before deleting it for good`);
  // No event: connectors already heard 'deleted' when it went to the trash.
}

/** Empties issues that have been in any workspace's trash longer than `TRASH_RETENTION_DAYS`. */
export async function purgeDeletedIssuesEverywhere(now = new Date()) {
  const purged = await db
    .delete(issues)
    .where(lt(issues.deletedAt, new Date(now.getTime() - RETENTION_MS)))
    .returning({ id: issues.id });
  return purged.length;
}

export async function addComment(ref: string, body: string, actor: Actor) {
  const issueId = await resolveIssueId(db, ref, actor);
  return insertComment(db, { issueId, body, ...credit(actor) });
}

/**
 * Connector entry point. First sight of (source, externalId) creates an issue; after that only
 * title/description/url are refreshed — status, priority, etc. you set in the app are never
 * overwritten by a re-sync.
 */
export async function upsertFromExternal(input: ExternalIssueInput, actor: Actor) {
  const { source } = actor;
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
      .where(
        and(
          inWorkspace(externalLinks, actor),
          eq(externalLinks.source, source),
          eq(externalLinks.externalId, input.externalId),
        ),
      );

    if (link) {
      const [target] = await tx
        .select({ deletedAt: issues.deletedAt })
        .from(issues)
        .where(eq(issues.id, link.issueId));
      // Deleted on purpose: a re-sync neither refreshes nor restores it.
      if (target?.deletedAt) {
        return { identifier: await identifierFor(tx, link.issueId), created: false };
      }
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
      await recordChanges(tx, link.issueId, before, actor);
      await notifyIssue(tx, { type: 'upsert', id: link.issueId }, actor);
      return { identifier: await identifierFor(tx, link.issueId), created: false };
    }

    const issue = await createIssueTx(tx, create, actor);
    await tx.insert(externalLinks).values({
      workspaceId: actor.workspaceId,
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
