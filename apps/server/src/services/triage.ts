import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { db, schema, type Executor } from '../db';
import { credit, type Actor } from './actor';
import { BadRequestError, NotFoundError } from './errors';
import { notifyIssue } from './events';
import { getIssuesByIds, resolveIssueRef, updateIssueTx } from './issues';
import type { Scope } from './scope';
import { inWorkspace, ofWorkspaceTeam } from './scoped';
import { insertComment } from './subscriptions';
import { activeIntakeTeam, createIntakeTeam, listTeams, resolveState, resolveTeam } from './teams';
import { createState, deleteStateTx } from './workflow-states';

const { comments, issues, teams, workflowStates } = schema;

/*
 * Linear's Triage, plus a workspace triage above the teams' (OpenSpec: triage, workspace-triage).
 *
 * - A team has triage on exactly when it has a status of type `triage`.
 * - Workspace triage is the intake team (`teams.kind = 'intake'`, statuses Triage + Canceled):
 *   issues created without a team land in it while it is on, and are routed to a team from there.
 *   Off = its Triage status is gone; the row stays so its issues keep their identifiers.
 * - Snooze hides an issue from the queue until a time or newer activity, evaluated at read time.
 */

const triageStateOf = async (ex: Executor, teamId: string) => {
  const [state] = await ex
    .select()
    .from(workflowStates)
    .where(and(eq(workflowStates.teamId, teamId), eq(workflowStates.type, 'triage')));
  return state ?? null;
};

async function regularTeam(ex: Executor, teamId: string, scope: Scope) {
  const [team] = await ex
    .select()
    .from(teams)
    .where(and(eq(teams.id, teamId), inWorkspace(teams, scope)));
  if (!team) throw new NotFoundError('Unknown team');
  if (team.kind === 'intake') {
    throw new BadRequestError('Turn the workspace triage on or off in Settings');
  }
  return team;
}

// --- Team triage on/off -------------------------------------------------------------------------

/** Turns the team's triage on (a "Triage" status); a no-op when it is already on. */
export async function enableTriage(teamId: string, scope: Scope) {
  await regularTeam(db, teamId, scope);
  return (
    (await triageStateOf(db, teamId)) ??
    createState({ teamId, name: 'Triage', type: 'triage' }, scope)
  );
}

/**
 * Turns the team's triage off: the issues waiting in it (snoozed and trashed ones too) move to
 * `replacementStateId` (default: the team's default status) through the history, and the Triage
 * status is deleted.
 */
export async function disableTriage(
  teamId: string,
  replacementStateId: string | undefined,
  actor: Actor,
) {
  await db.transaction(async (tx) => {
    await regularTeam(tx, teamId, actor);
    const triage = await triageStateOf(tx, teamId);
    if (!triage) return;
    const replacementId = replacementStateId ?? (await resolveState(tx, teamId, {})).id;
    await deleteStateTx(tx, { id: triage.id, replacementId }, actor);
  });
}

// --- Workspace triage on/off --------------------------------------------------------------------

/** The intake team (on or off) and whether workspace triage is on. */
export async function getWorkspaceTriage(scope: Scope) {
  const [team] = await db
    .select()
    .from(teams)
    .where(and(inWorkspace(teams, scope), eq(teams.kind, 'intake')));
  return { enabled: !!team && !!(await triageStateOf(db, team.id)), team: team ?? null };
}

/**
 * Turns workspace triage on: creates the intake team with `key` the first time, else reuses it
 * (its key and numbering carry over) and gives it back its Triage status.
 */
export async function enableWorkspaceTriage(input: { key?: string }, scope: Scope) {
  await db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`workspace-triage:${scope.workspaceId}`}))`,
    );
    const [team] = await tx
      .select()
      .from(teams)
      .where(and(inWorkspace(teams, scope), eq(teams.kind, 'intake')));
    if (!team) {
      if (!input.key) throw new BadRequestError('Choose an identifier for the workspace triage');
      await createIntakeTeam(tx, { key: input.key }, scope);
      return;
    }
    if (await triageStateOf(tx, team.id)) return;
    await tx
      .update(workflowStates)
      .set({ position: sql`${workflowStates.position} + 1` })
      .where(eq(workflowStates.teamId, team.id));
    await tx.insert(workflowStates).values({
      teamId: team.id,
      name: 'Triage',
      type: 'triage',
      color: '#e8833a',
      position: 0,
    });
  });
  return getWorkspaceTriage(scope);
}

/**
 * Turns workspace triage off. Refused while unrouted issues are waiting (snoozed ones too); issues
 * in the trash are moved to Canceled. New issues without a team go to the first team again.
 */
export async function disableWorkspaceTriage(actor: Actor) {
  await db.transaction(async (tx) => {
    const team = await activeIntakeTeam(tx, actor);
    if (!team) return;
    const triage = (await triageStateOf(tx, team.id))!;
    const [waiting] = await tx
      .select({ n: sql<number>`count(*)`.mapWith(Number) })
      .from(issues)
      .where(and(eq(issues.stateId, triage.id), isNull(issues.deletedAt)));
    if (waiting!.n > 0) {
      throw new BadRequestError(
        `${waiting!.n} unrouted issue${waiting!.n === 1 ? ' is' : 's are'} waiting: route, decline or delete them first`,
      );
    }
    const canceled = await resolveState(tx, team.id, { state: 'Canceled' }).catch(async () => {
      const [first] = await tx
        .select()
        .from(workflowStates)
        .where(and(eq(workflowStates.teamId, team.id), eq(workflowStates.type, 'canceled')));
      return first!;
    });
    await deleteStateTx(tx, { id: triage.id, replacementId: canceled.id }, actor);
  });
  return getWorkspaceTriage(actor);
}

// --- Actions ------------------------------------------------------------------------------------

/** The issue `ref`, which must be in its team's triage. */
async function triageIssue(ex: Executor, ref: string, scope: Scope) {
  const id = await resolveIssueRef(ref, scope);
  const [row] = await ex
    .select({ issue: issues, state: workflowStates, team: teams })
    .from(issues)
    .innerJoin(workflowStates, eq(workflowStates.id, issues.stateId))
    .innerJoin(teams, eq(teams.id, issues.teamId))
    .where(eq(issues.id, id));
  if (!row || row.issue.deletedAt) throw new NotFoundError(`Issue ${ref} not found`);
  if (row.state.type !== 'triage') {
    throw new BadRequestError(`${row.team.key}-${row.issue.number} is not in triage`);
  }
  return row;
}

async function comment(ex: Executor, issueId: string, body: string | undefined, actor: Actor) {
  const text = body?.trim();
  if (text) await insertComment(ex, { issueId, body: text, ...credit(actor) });
}

/**
 * Accepts a triage issue into its team's workflow (the team's default status), with an optional
 * comment. An unrouted issue (workspace triage) has no workflow of its own: give `teamKey`, and it
 * is routed there and accepted.
 */
export async function acceptIssue(
  ref: string,
  input: { comment?: string; teamKey?: string } = {},
  actor: Actor,
) {
  const id = await db.transaction(async (tx) => {
    const { issue, team } = await triageIssue(tx, ref, actor);
    if (team.kind === 'intake' || (input.teamKey && input.teamKey.toUpperCase() !== team.key)) {
      if (!input.teamKey) throw new BadRequestError('Choose the team to accept it into');
      return routeTx(tx, issue.id, { teamKey: input.teamKey, accept: true }, input.comment, actor);
    }
    const state = await resolveState(tx, team.id, {});
    await updateIssueTx(tx, issue.id, { stateId: state.id }, actor);
    await comment(tx, issue.id, input.comment, actor);
    return issue.id;
  });
  return (await getIssuesByIds([id], actor))[0]!;
}

/** Declines a triage issue: its team's first canceled status, with an optional comment. */
export async function declineIssue(ref: string, input: { comment?: string } = {}, actor: Actor) {
  const id = await db.transaction(async (tx) => {
    const { issue, team } = await triageIssue(tx, ref, actor);
    const [canceled] = await tx
      .select()
      .from(workflowStates)
      .where(and(eq(workflowStates.teamId, team.id), eq(workflowStates.type, 'canceled')))
      .orderBy(asc(workflowStates.position))
      .limit(1);
    await updateIssueTx(tx, issue.id, { stateId: canceled!.id }, actor);
    await comment(tx, issue.id, input.comment, actor);
    return issue.id;
  });
  return (await getIssuesByIds([id], actor))[0]!;
}

/**
 * Routes a triage issue to another team, like a team move (its next number; the old identifier
 * keeps resolving): into that team's triage, or — with `accept`, or when the team has triage off —
 * into its default status.
 */
export async function routeIssue(
  ref: string,
  input: { teamKey: string; accept?: boolean; comment?: string },
  actor: Actor,
) {
  const id = await db.transaction(async (tx) => {
    const { issue } = await triageIssue(tx, ref, actor);
    return routeTx(
      tx,
      issue.id,
      { teamKey: input.teamKey, accept: !!input.accept },
      input.comment,
      actor,
    );
  });
  return (await getIssuesByIds([id], actor))[0]!;
}

async function routeTx(
  tx: Executor,
  issueId: string,
  input: { teamKey: string; accept: boolean },
  body: string | undefined,
  actor: Actor,
) {
  const target = await resolveTeam(tx, { teamKey: input.teamKey }, actor);
  if (target.kind === 'intake') throw new BadRequestError('Route it to a team');
  const triage = await triageStateOf(tx, target.id);
  const state = !input.accept && triage ? triage : await resolveState(tx, target.id, {});
  await updateIssueTx(tx, issueId, { teamId: target.id, stateId: state.id }, actor);
  await comment(tx, issueId, body, actor);
  return issueId;
}

/** Hides a triage issue from the queue until `until`, or until something newer happens to it. */
export async function snoozeIssue(ref: string, until: Date, scope: Scope) {
  if (!(until.getTime() > Date.now()))
    throw new BadRequestError('Snooze until a time in the future');
  await db.transaction(async (tx) => {
    const { issue } = await triageIssue(tx, ref, scope);
    await tx
      .update(issues)
      .set({ triageSnoozedUntil: until, triageSnoozedAt: new Date() })
      .where(eq(issues.id, issue.id));
    // No history row (that would wake it), but listeners still hear of the change.
    await notifyIssue(tx, { type: 'upsert', id: issue.id }, scope);
  });
}

export async function unsnoozeIssue(ref: string, scope: Scope) {
  await db.transaction(async (tx) => {
    const { issue } = await triageIssue(tx, ref, scope);
    await tx
      .update(issues)
      .set({ triageSnoozedUntil: null, triageSnoozedAt: null })
      .where(eq(issues.id, issue.id));
    // No history row (that would wake it), but listeners still hear of the change.
    await notifyIssue(tx, { type: 'upsert', id: issue.id }, scope);
  });
}

// --- Queues -------------------------------------------------------------------------------------

/**
 * Still snoozed: the time hasn't come and nothing (a comment, a change from any source) happened
 * since it was snoozed. Snoozing writes no history row, so it can't wake itself.
 */
const stillSnoozed = sql<boolean>`(
  ${issues.triageSnoozedUntil} is not null
  and ${issues.triageSnoozedUntil} > now()
  and not exists (
    select 1 from ${schema.issueHistory} h
    where h.issue_id = ${issues.id} and h.created_at > ${issues.triageSnoozedAt}
  )
  and not exists (
    select 1 from ${comments} c
    where c.issue_id = ${issues.id} and c.created_at > ${issues.triageSnoozedAt}
  )
)`;

async function triageRows(filter: { teamId?: string; includeSnoozed?: boolean }, scope: Scope) {
  return db
    .select({ id: issues.id, teamId: issues.teamId, snoozed: stillSnoozed })
    .from(issues)
    .innerJoin(workflowStates, eq(workflowStates.id, issues.stateId))
    .where(
      and(
        inWorkspace(issues, scope),
        eq(workflowStates.type, 'triage'),
        isNull(issues.deletedAt),
        filter.teamId ? eq(issues.teamId, filter.teamId) : undefined,
        filter.includeSnoozed ? undefined : sql`not ${stillSnoozed}`,
      ),
    )
    .orderBy(sql`${issues.createdAt} desc`)
    .limit(500);
}

/**
 * The triage queues, newest first: one group per team with triage on — the workspace triage's
 * (unrouted) first, then the teams in hierarchy order, empty ones included — or just `teamKey`'s.
 */
export async function listTriage(
  filter: { teamKey?: string; includeSnoozed?: boolean },
  scope: Scope,
) {
  const team = filter.teamKey ? await resolveTeam(db, { teamKey: filter.teamKey }, scope) : null;
  const rows = await triageRows({ teamId: team?.id, includeSnoozed: filter.includeSnoozed }, scope);
  const presented = new Map(
    (
      await getIssuesByIds(
        rows.map((r) => r.id),
        scope,
      )
    ).map((i) => [i.id, i]),
  );
  const snoozed = new Map(rows.map((r) => [r.id, r.snoozed]));

  const triageTeams = new Set(
    (
      await db
        .select({ teamId: workflowStates.teamId })
        .from(workflowStates)
        .where(
          and(eq(workflowStates.type, 'triage'), ofWorkspaceTeam(workflowStates.teamId, scope)),
        )
    ).map((s) => s.teamId),
  );
  const intake = await activeIntakeTeam(db, scope);
  const order = [
    ...(intake ? [{ ...intake, depth: 0 }] : []),
    ...(await listTeams(scope)).filter((t) => triageTeams.has(t.id)),
  ].filter((t) => !team || t.id === team.id);

  return order.map((t) => ({
    team: { id: t.id, key: t.key, name: t.name, icon: t.icon, kind: t.kind, depth: t.depth },
    issues: rows
      .filter((r) => r.teamId === t.id && presented.has(r.id))
      .map((r) => ({ ...presented.get(r.id)!, snoozed: snoozed.get(r.id)! })),
  }));
}

/** Waiting (not snoozed) triage issues per team and in all, for the sidebar. */
export async function triageCounts(scope: Scope) {
  const rows = await triageRows({}, scope);
  const byTeam: Record<string, number> = {};
  for (const r of rows) byTeam[r.teamId] = (byTeam[r.teamId] ?? 0) + 1;
  const { enabled, team } = await getWorkspaceTriage(scope);
  const teamsWithTriage = await db
    .select({ id: teams.id, key: teams.key })
    .from(teams)
    .where(
      and(
        inWorkspace(teams, scope),
        inArray(
          teams.id,
          db
            .select({ id: workflowStates.teamId })
            .from(workflowStates)
            .where(eq(workflowStates.type, 'triage')),
        ),
      ),
    );
  return {
    total: rows.length,
    byTeam,
    workspace: enabled ? { teamId: team!.id, key: team!.key } : null,
    // Keys of the regular teams with triage on (the sidebar shows a Triage row under each).
    teamKeys: teamsWithTriage.filter((t) => t.id !== team?.id).map((t) => t.key),
  };
}
