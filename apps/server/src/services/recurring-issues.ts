import { and, eq, inArray, lte } from 'drizzle-orm';
import { db, schema, type Executor } from '../db';
import { addDays, addMonths, addWeeks, addYears, todayISO } from '../lib/dates';
import type { Actor } from './actor';
import { assignableId, resolveAssignee } from './assignees';
import { NotFoundError } from './errors';
import { presentDates } from './fuzzy-columns';
import { createIssueTx, projectFor, projectForMilestone } from './issues';
import { labelIdsFor } from './labels';
import type { Scope } from './scope';
import { ofWorkspaceTeam } from './scoped';
import {
  createIssueInput,
  type CreateRecurringIssueInput,
  type RecurrenceUnit,
  type UpdateRecurringIssueInput,
} from './schemas';
import { resolveTeam } from './teams';

const { recurringIssues, recurringIssueLabels, labels, assignees, teams } = schema;

const listWith = {
  team: true,
  assignee: { columns: { image: false } },
  project: true,
  milestone: true,
  labels: { with: { label: true } },
} as const;

/** Flattens the label join rows, like `issues.ts`'s `present`. */
function present<
  T extends {
    labels: { label: typeof labels.$inferSelect }[];
    project: typeof schema.projects.$inferSelect | null;
  },
>(row: T) {
  const { labels: joined, ...rest } = row;
  return {
    ...rest,
    project: rest.project && presentDates(rest.project),
    labels: joined.map((l) => l.label),
  };
}

async function setRecurringIssueLabels(
  ex: Executor,
  recurringIssueId: string,
  teamId: string,
  names: string[],
  scope: Scope,
) {
  await ex
    .delete(recurringIssueLabels)
    .where(eq(recurringIssueLabels.recurringIssueId, recurringIssueId));
  const ids = await labelIdsFor(ex, teamId, names, scope);
  if (ids.length) {
    await ex
      .insert(recurringIssueLabels)
      .values(ids.map((labelId) => ({ recurringIssueId, labelId })));
  }
}

async function getRecurringIssue(id: string, scope: Scope) {
  const row = await db.query.recurringIssues.findFirst({
    where: and(eq(recurringIssues.id, id), ofWorkspaceTeam(recurringIssues.teamId, scope)),
    with: listWith,
  });
  if (!row) throw new NotFoundError(`Recurring issue ${id} not found`);
  return present(row);
}

export async function listRecurringIssues(scope: Scope) {
  const rows = await db.query.recurringIssues.findMany({
    where: ofWorkspaceTeam(recurringIssues.teamId, scope),
    with: listWith,
  });
  return rows.map(present).toSorted((a, b) => a.nextRunAt.localeCompare(b.nextRunAt));
}

async function createRecurringIssueTx(
  ex: Executor,
  input: CreateRecurringIssueInput,
  actor: Actor,
) {
  const team = await resolveTeam(ex, input, actor);
  const projectId = await projectFor(ex, input, actor);

  const [row] = await ex
    .insert(recurringIssues)
    .values({
      teamId: team.id,
      title: input.title,
      description: input.description,
      priority: input.priority ?? 0,
      assigneeId: input.assignee ? await resolveAssignee(ex, input.assignee, actor) : null,
      projectId,
      milestoneId: input.milestoneId,
      intervalCount: input.intervalCount,
      intervalUnit: input.intervalUnit,
      nextRunAt: input.firstDueDate,
    })
    .returning();

  if (input.labels?.length)
    await setRecurringIssueLabels(ex, row!.id, team.id, input.labels, actor);
  return row!;
}

export async function createRecurringIssue(input: CreateRecurringIssueInput, actor: Actor) {
  const row = await db.transaction((tx) => createRecurringIssueTx(tx, input, actor));
  // Due today (or already overdue): spawn its first issue now rather than waiting for the next
  // timer tick, up to INTERVAL_MS away. Awaited (not fire-and-forget) so callers — including a
  // rapid follow-up like pausing right after create — see settled state; a failure here is
  // swallowed so it never fails the create, since the timer will pick it up on its next pass anyway.
  await runDueRecurringIssuesEverywhere().catch((err) =>
    console.error('runDueRecurringIssues failed', err),
  );
  return getRecurringIssue(row.id, actor);
}

export async function updateRecurringIssue(
  id: string,
  patch: UpdateRecurringIssueInput,
  actor: Actor,
) {
  await db.transaction(async (tx) => {
    const [current] = await tx
      .select()
      .from(recurringIssues)
      .where(and(eq(recurringIssues.id, id), ofWorkspaceTeam(recurringIssues.teamId, actor)));
    if (!current) throw new NotFoundError(`Recurring issue ${id} not found`);

    const set: Partial<typeof recurringIssues.$inferInsert> = { updatedAt: new Date() };
    if (patch.title !== undefined) set.title = patch.title;
    if (patch.description !== undefined) set.description = patch.description;
    if (patch.priority !== undefined) set.priority = patch.priority;
    if (patch.assignee !== undefined)
      set.assigneeId = await resolveAssignee(tx, patch.assignee, actor);
    if (patch.projectId !== undefined) {
      set.projectId = await projectFor(tx, { ...patch, milestoneId: undefined }, actor);
    }
    if (patch.milestoneId) {
      set.projectId = await projectForMilestone(tx, patch.milestoneId, patch.projectId, actor);
      set.milestoneId = patch.milestoneId;
    } else if (patch.milestoneId === null) {
      set.milestoneId = null;
    } else if (patch.projectId !== undefined && patch.projectId !== current.projectId) {
      // Moved to another project (or none): the old project's milestone no longer applies.
      set.milestoneId = null;
    }
    if (patch.intervalCount !== undefined) set.intervalCount = patch.intervalCount;
    if (patch.intervalUnit !== undefined) set.intervalUnit = patch.intervalUnit;
    if (patch.active !== undefined) {
      set.active = patch.active;
      // Resuming a paused template doesn't spawn once for every interval that passed while
      // paused: jump the schedule to now instead of leaving it in the past.
      const today = todayISO();
      if (patch.active && !current.active && current.nextRunAt < today) set.nextRunAt = today;
    }

    await tx.update(recurringIssues).set(set).where(eq(recurringIssues.id, id));
    if (patch.labels) await setRecurringIssueLabels(tx, id, current.teamId, patch.labels, actor);
  });
  // Resuming a template that's now due today shouldn't wait for the next timer tick either. Same
  // awaited, error-swallowing best-effort as createRecurringIssue.
  if (patch.active) {
    await runDueRecurringIssuesEverywhere().catch((err) =>
      console.error('runDueRecurringIssues failed', err),
    );
  }
  return getRecurringIssue(id, actor);
}

export async function deleteRecurringIssue(id: string, scope: Scope) {
  const deleted = await db
    .delete(recurringIssues)
    .where(and(eq(recurringIssues.id, id), ofWorkspaceTeam(recurringIssues.teamId, scope)))
    .returning({ id: recurringIssues.id });
  if (!deleted.length) throw new NotFoundError(`Recurring issue ${id} not found`);
}

function advance(nextRunAt: string, count: number, unit: RecurrenceUnit): string {
  switch (unit) {
    case 'day':
      return addDays(nextRunAt, count);
    case 'week':
      return addWeeks(nextRunAt, count);
    case 'month':
      return addMonths(nextRunAt, count);
    case 'year':
      return addYears(nextRunAt, count);
  }
}

/**
 * Spawns, in every workspace, one issue per active template whose `nextRunAt` has passed, then advances `nextRunAt` by
 * one interval from its previous value — a single catch-up step per template per call, not a loop
 * back to today, so a long outage produces exactly one issue, not a backlog (the next call catches
 * up the next occurrence, if still due). Called by `services/recurring-runtime.ts`'s timer, and
 * opportunistically after creating or resuming a template so a due-today one doesn't wait for the
 * next tick.
 *
 * Two calls can legitimately overlap (the timer firing again before a slow prior call finishes, or
 * an opportunistic call racing the timer) — `FOR UPDATE SKIP LOCKED` on the per-template re-check
 * makes that safe: whichever call gets there first processes the row, the other skips it instead of
 * spawning a duplicate. One throwing template is logged and skipped rather than aborting the whole
 * batch, so it can never permanently block every other template's schedule.
 */
export async function runDueRecurringIssuesEverywhere() {
  const today = todayISO();
  const due = await db
    .select({ id: recurringIssues.id, workspaceId: teams.workspaceId })
    .from(recurringIssues)
    .innerJoin(teams, eq(teams.id, recurringIssues.teamId))
    .where(and(eq(recurringIssues.active, true), lte(recurringIssues.nextRunAt, today)));

  for (const { id, workspaceId } of due) {
    // Everything a template spawns stays in its own team's workspace.
    const scope = { workspaceId };
    try {
      await db.transaction(async (tx) => {
        const [template] = await tx
          .select()
          .from(recurringIssues)
          .where(eq(recurringIssues.id, id))
          .for('update', { skipLocked: true });
        // Not found: already claimed by an overlapping call, or paused/edited/deleted since the
        // select above. Either way, nothing to do.
        if (!template || !template.active || template.nextRunAt > today) return;

        const templateLabels = await tx
          .select({ name: labels.name })
          .from(recurringIssueLabels)
          .innerJoin(labels, eq(labels.id, recurringIssueLabels.labelId))
          .where(eq(recurringIssueLabels.recurringIssueId, template.id));

        // Someone who lost access isn't given new work: the issue is spawned unassigned.
        const assignee =
          template.assigneeId && (await assignableId(tx, template.assigneeId, scope));

        // Re-validate against the same schema every other issue-creation path goes through
        // (createIssueTx itself doesn't), so a future tightening of createIssueInput still covers
        // recurring spawns.
        const spawn = createIssueInput.parse({
          teamId: template.teamId,
          title: template.title,
          description: template.description ?? undefined,
          priority: template.priority,
          assignee: assignee || undefined,
          projectId: template.projectId ?? undefined,
          milestoneId: template.milestoneId ?? undefined,
          dueDate: template.nextRunAt,
          labels: templateLabels.map((l) => l.name),
        });
        await createIssueTx(tx, spawn, { ...scope, source: 'recurring', userId: null });

        const nextRunAt = advance(
          template.nextRunAt,
          template.intervalCount,
          template.intervalUnit,
        );
        await tx
          .update(recurringIssues)
          .set({ nextRunAt, updatedAt: new Date() })
          .where(eq(recurringIssues.id, id));
      });
    } catch (err) {
      // One broken template (e.g. its team lost its workflow states) must not stop the rest of
      // the batch from spawning, or block them again on every future tick.
      console.error(`runDueRecurringIssues: template ${id} failed`, err);
    }
  }
}
