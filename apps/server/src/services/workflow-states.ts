import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { db, schema, type Executor } from '../db';
import type { Actor } from './actor';
import { BadRequestError, NotFoundError } from './errors';
import { notifyIssue } from './events';
import { recordChanges, snapshotIssue } from './history';
import type { Scope } from './scope';
import { inWorkspace, ofWorkspaceTeam } from './scoped';

const { issues, teams, workflowStates } = schema;

type StateType = (typeof workflowStates.$inferSelect)['type'];

/**
 * The order a team's statuses are kept in (`position`): grouped by type, in workflow order. Every
 * write renumbers the team's statuses to keep the groups contiguous, so "the first status of a
 * type" (a team move's fallback, the done button's state, the default for new issues) is
 * well-defined.
 */
export const STATE_TYPES = [
  'triage',
  'backlog',
  'unstarted',
  'started',
  'completed',
  'canceled',
] as const;
const typeRank = (type: StateType) => STATE_TYPES.indexOf(type);

export async function listStates(teamId: string, scope: Scope) {
  return db
    .select()
    .from(workflowStates)
    .where(and(eq(workflowStates.teamId, teamId), ofWorkspaceTeam(workflowStates.teamId, scope)))
    .orderBy(asc(workflowStates.position));
}

/** Live (not trashed) issues per status of the team, for team settings. */
export async function stateIssueCounts(teamId: string, scope: Scope) {
  const rows = await db
    .select({ stateId: issues.stateId, count: sql<number>`count(*)`.mapWith(Number) })
    .from(issues)
    .where(and(eq(issues.teamId, teamId), inWorkspace(issues, scope), isNull(issues.deletedAt)))
    .groupBy(issues.stateId);
  return Object.fromEntries(rows.map((r) => [r.stateId, r.count])) as Record<string, number>;
}

/** The team's statuses, locked, so concurrent edits of one team's workflow apply one at a time. */
const lockedStates = (tx: Executor, teamId: string, scope: Scope) =>
  tx
    .select()
    .from(workflowStates)
    .where(and(eq(workflowStates.teamId, teamId), ofWorkspaceTeam(workflowStates.teamId, scope)))
    .orderBy(asc(workflowStates.position))
    .for('update');

/** Writes `position` 0..n for `ordered` after a stable sort by type; only rows that changed. */
async function renumber(tx: Executor, ordered: (typeof workflowStates.$inferSelect)[]) {
  const sorted = ordered.toSorted((a, b) => typeRank(a.type) - typeRank(b.type));
  for (const [position, state] of sorted.entries()) {
    if (state.position === position) continue;
    await tx.update(workflowStates).set({ position }).where(eq(workflowStates.id, state.id));
  }
}

function cleanName(name: string) {
  const trimmed = name.trim();
  if (!trimmed) throw new BadRequestError('Status name is required');
  if (trimmed.length > 50) throw new BadRequestError('Status name is too long');
  return trimmed;
}

/** Names are matched case-insensitively (`resolveState`, Obsidian), so they must be unique that way. */
function assertNameFree(states: { id: string; name: string }[], name: string, exceptId?: string) {
  const clash = states.find(
    (s) => s.id !== exceptId && s.name.toLowerCase() === name.toLowerCase(),
  );
  if (clash) throw new BadRequestError(`This team already has a status named "${clash.name}"`);
}

/** The workspace's intake team has fixed statuses (Triage, Canceled): see services/triage.ts. */
async function assertEditable(ex: Executor, teamId: string) {
  const [team] = await ex.select({ kind: teams.kind }).from(teams).where(eq(teams.id, teamId));
  if (team?.kind === 'intake') {
    throw new BadRequestError("The workspace triage's statuses can't be changed");
  }
}

async function stateById(ex: Executor, id: string, scope: Scope) {
  const [state] = await ex
    .select()
    .from(workflowStates)
    .where(and(eq(workflowStates.id, id), ofWorkspaceTeam(workflowStates.teamId, scope)));
  if (!state) throw new NotFoundError('Unknown status');
  return state;
}

/** A new status at the end of its type's group. */
export async function createState(
  input: { teamId: string; name: string; type: StateType },
  scope: Scope,
) {
  const name = cleanName(input.name);
  return db.transaction(async (tx) => {
    const states = await lockedStates(tx, input.teamId, scope);
    if (states.length === 0) throw new BadRequestError('Unknown team');
    await assertEditable(tx, input.teamId);
    assertNameFree(states, name);
    // Triage is one queue per team (turned on and off in team settings).
    if (input.type === 'triage' && states.some((s) => s.type === 'triage')) {
      throw new BadRequestError('This team already has a triage status');
    }
    const [created] = await tx
      .insert(workflowStates)
      .values({ teamId: input.teamId, name, type: input.type, position: states.length })
      .returning();
    await renumber(tx, [...states, created!]);
    return created!;
  });
}

/**
 * Renames a status. Issues and history refer to it by id or by a name snapshot, so nothing else
 * changes; its live issues are announced so Obsidian rewrites their notes' `status:`.
 */
export async function updateState(input: { id: string; name: string }, scope: Scope) {
  const name = cleanName(input.name);
  return db.transaction(async (tx) => {
    const current = await stateById(tx, input.id, scope);
    const states = await lockedStates(tx, current.teamId, scope);
    await assertEditable(tx, current.teamId);
    assertNameFree(states, name, current.id);
    const [updated] = await tx
      .update(workflowStates)
      .set({ name })
      .where(eq(workflowStates.id, input.id))
      .returning();
    if (name !== current.name) {
      const affected = await tx
        .select({ id: issues.id })
        .from(issues)
        .where(and(eq(issues.stateId, input.id), isNull(issues.deletedAt)));
      for (const { id } of affected) await notifyIssue(tx, { type: 'upsert', id }, scope);
    }
    return updated!;
  });
}

/**
 * Reorders the team's statuses: `ids` lists each of them once. A status can't leave its type's
 * group — the order is re-sorted by type, keeping `ids`' order within each group.
 */
export async function reorderStates(input: { teamId: string; ids: string[] }, scope: Scope) {
  await db.transaction(async (tx) => {
    const states = await lockedStates(tx, input.teamId, scope);
    await assertEditable(tx, input.teamId);
    const byId = new Map(states.map((s) => [s.id, s]));
    if (new Set(input.ids).size !== input.ids.length || input.ids.length !== states.length) {
      throw new BadRequestError("Reorder must list each of the team's statuses exactly once");
    }
    const ordered = input.ids.map((id) => {
      const state = byId.get(id);
      if (!state) throw new BadRequestError(`Status ${id} is not in this team`);
      return state;
    });
    await renumber(tx, ordered);
  });
}

/**
 * Deletes a status, moving its issues (trashed ones too) to `replacementId`, another status of the
 * same team, through the history like any status change. The last status of a type can't go:
 * other code relies on each type having one (new issues, the done button, team moves) — except
 * triage, which is optional (deleting it turns the team's triage off).
 */
export async function deleteState(input: { id: string; replacementId: string }, actor: Actor) {
  await db.transaction(async (tx) => {
    const current = await stateById(tx, input.id, actor);
    await assertEditable(tx, current.teamId);
    await deleteStateTx(tx, input, actor);
  });
}

/** `deleteState` without the intake-team guard, for services/triage.ts. */
export async function deleteStateTx(
  tx: Executor,
  input: { id: string; replacementId: string },
  actor: Actor,
) {
  {
    const current = await stateById(tx, input.id, actor);
    const states = await lockedStates(tx, current.teamId, actor);
    if (
      current.type !== 'triage' &&
      !states.some((s) => s.type === current.type && s.id !== current.id)
    ) {
      throw new BadRequestError(`A team needs at least one ${current.type} status`);
    }
    const replacement = states.find((s) => s.id === input.replacementId);
    if (!replacement || replacement.id === current.id) {
      throw new BadRequestError('Pick another status of this team for its issues');
    }

    const affected = await tx
      .select({ id: issues.id, deletedAt: issues.deletedAt })
      .from(issues)
      .where(eq(issues.stateId, current.id));
    const sameType = replacement.type === current.type;
    for (const issue of affected) {
      const before = await snapshotIssue(tx, issue.id);
      const now = new Date();
      await tx
        .update(issues)
        .set({
          stateId: replacement.id,
          updatedAt: now,
          // Leaving triage ends a snooze (only one triage status per team, so it always leaves).
          ...(current.type === 'triage' && { triageSnoozedUntil: null, triageSnoozedAt: null }),
          // Like a status picked by hand: a change of type restamps when it was finished.
          ...(sameType
            ? {}
            : {
                completedAt: replacement.type === 'completed' ? now : null,
                canceledAt: replacement.type === 'canceled' ? now : null,
              }),
        })
        .where(eq(issues.id, issue.id));
      await recordChanges(tx, issue.id, before, actor);
      if (!issue.deletedAt) await notifyIssue(tx, { type: 'upsert', id: issue.id }, actor);
    }

    await tx.delete(workflowStates).where(eq(workflowStates.id, current.id));
    await renumber(
      tx,
      states.filter((s) => s.id !== current.id),
    );
  }
}
