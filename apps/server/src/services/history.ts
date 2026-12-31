import { desc, eq } from 'drizzle-orm';
import { schema, type Executor } from '../db';
import { credit, type Actor } from './actor';
import {
  diffSnapshots,
  sameValue,
  type HistoryEntry,
  type IssueSnapshot,
  type LinkSnapshot,
  type RelationSnapshot,
} from './history-diff';
import { tokenOf } from './fuzzy-columns';

const { issues, issueHistory } = schema;

/**
 * A burst of edits to one field by the same person and source (typing a title, Obsidian autosaving a note
 * every ~2s, clicking through statuses) becomes one entry, like Linear's: the newest entry is
 * updated in place if it is this recent.
 */
const COALESCE_MS = 5 * 60_000;

/** The same person through the same thing: only then do two changes merge or cancel out. */
const sameActor = (row: Pick<Actor, 'source' | 'userId'>, actor: Actor) =>
  row.source === actor.source && row.userId === actor.userId;

/** The issue's current values, as the history records them. */
export async function snapshotIssue(ex: Executor, issueId: string): Promise<IssueSnapshot> {
  const row = await ex.query.issues.findFirst({
    where: eq(issues.id, issueId),
    with: {
      team: true,
      state: true,
      assignee: { columns: { image: false } },
      project: true,
      milestone: true,
      labels: { with: { label: true } },
    },
  });
  if (!row) throw new Error(`Issue ${issueId} vanished mid-transaction`);
  return {
    team: {
      key: row.team.key,
      name: row.team.name,
      identifier: `${row.team.key}-${row.number}`,
    },
    title: row.title,
    description: row.description,
    status: { name: row.state.name, type: row.state.type },
    priority: row.priority,
    assignee: row.assignee && { name: row.assignee.name, kind: row.assignee.kind },
    dueDate: row.dueDate,
    dueTime: row.dueTime,
    target: tokenOf(row.targetDate, row.targetResolution),
    project: row.project && { name: row.project.name },
    milestone: row.milestone && { name: row.milestone.name },
    labels: row.labels.map((l) => l.label.name).toSorted(),
  };
}

/** Writes what changed between `before` and the issue's state now. Call inside the write's transaction. */
export async function recordChanges(
  ex: Executor,
  issueId: string,
  before: IssueSnapshot,
  actor: Actor,
) {
  const after = await snapshotIssue(ex, issueId);
  for (const entry of diffSnapshots(before, after)) await record(ex, issueId, entry, actor);
}

export async function recordCreated(ex: Executor, issueId: string, actor: Actor) {
  await ex.insert(issueHistory).values({ issueId, field: 'created', ...credit(actor) });
}

/** Moved to the trash. `at` is the issue's `deletedAt`, so the two match exactly. */
export async function recordDeleted(ex: Executor, issueId: string, actor: Actor, at: Date) {
  await ex
    .insert(issueHistory)
    .values({ issueId, field: 'deleted', ...credit(actor), createdAt: at });
}

/** Out of the trash. Undoing one's own delete within the burst window erases both instead. */
export async function recordRestored(ex: Executor, issueId: string, actor: Actor) {
  const now = new Date();
  const [last] = await ex
    .select()
    .from(issueHistory)
    .where(eq(issueHistory.issueId, issueId))
    .orderBy(desc(issueHistory.createdAt))
    .limit(1);
  if (
    last?.field === 'deleted' &&
    sameActor(last, actor) &&
    now.getTime() - last.createdAt.getTime() < COALESCE_MS
  ) {
    await ex.delete(issueHistory).where(eq(issueHistory.id, last.id));
    return;
  }
  await ex
    .insert(issueHistory)
    .values({ issueId, field: 'restored', ...credit(actor), createdAt: now });
}

/** A resource linked (`from` null) or removed (`to` null). Removing a link one just added erases both. */
export async function recordLink(
  ex: Executor,
  issueId: string,
  change: { from: LinkSnapshot | null; to: LinkSnapshot | null },
  actor: Actor,
) {
  const now = new Date();
  if (change.from && !change.to) {
    const [last] = await ex
      .select()
      .from(issueHistory)
      .where(eq(issueHistory.issueId, issueId))
      .orderBy(desc(issueHistory.createdAt))
      .limit(1);
    if (
      last?.field === 'link' &&
      sameActor(last, actor) &&
      !last.from &&
      (last.to as LinkSnapshot | null)?.url === change.from.url &&
      now.getTime() - last.createdAt.getTime() < COALESCE_MS
    ) {
      await ex.delete(issueHistory).where(eq(issueHistory.id, last.id));
      return;
    }
  }
  await ex.insert(issueHistory).values({
    issueId,
    field: 'link',
    from: change.from,
    to: change.to,
    ...credit(actor),
    createdAt: now,
  });
}

/**
 * A relation added (`from` null) or removed (`to` null), from `issueId`'s side; written once for each
 * of the two issues. Removing a relation one just added erases the "added" entry instead.
 */
export async function recordRelation(
  ex: Executor,
  issueId: string,
  change: { from: RelationSnapshot | null; to: RelationSnapshot | null },
  actor: Actor,
) {
  const now = new Date();
  if (change.from && !change.to) {
    const [last] = await ex
      .select()
      .from(issueHistory)
      .where(eq(issueHistory.issueId, issueId))
      .orderBy(desc(issueHistory.createdAt))
      .limit(1);
    if (
      last?.field === 'relation' &&
      sameActor(last, actor) &&
      !last.from &&
      (last.to as RelationSnapshot | null)?.issueId === change.from.issueId &&
      now.getTime() - last.createdAt.getTime() < COALESCE_MS
    ) {
      await ex.delete(issueHistory).where(eq(issueHistory.id, last.id));
      return;
    }
  }
  await ex.insert(issueHistory).values({
    issueId,
    field: 'relation',
    from: change.from,
    to: change.to,
    ...credit(actor),
    createdAt: now,
  });
}

async function record(ex: Executor, issueId: string, entry: HistoryEntry, actor: Actor) {
  const now = new Date();
  // Labels carry a delta, not a value, so they aren't merged. Team moves aren't either: each one
  // records an identifier the issue had, which must keep resolving.
  if (entry.field !== 'labels' && entry.field !== 'team') {
    const [last] = await ex
      .select()
      .from(issueHistory)
      .where(eq(issueHistory.issueId, issueId))
      .orderBy(desc(issueHistory.createdAt))
      .limit(1);
    if (
      last &&
      last.field === entry.field &&
      sameActor(last, actor) &&
      now.getTime() - last.createdAt.getTime() < COALESCE_MS
    ) {
      // Changed back to where the burst started (and not a description, which has no value):
      // nothing happened after all.
      if (entry.field !== 'description' && sameValue(last.from, entry.to)) {
        await ex.delete(issueHistory).where(eq(issueHistory.id, last.id));
      } else {
        await ex
          .update(issueHistory)
          .set({ to: entry.to, createdAt: now })
          .where(eq(issueHistory.id, last.id));
      }
      return;
    }
  }
  await ex.insert(issueHistory).values({
    issueId,
    field: entry.field,
    from: entry.from,
    to: entry.to,
    ...credit(actor),
    createdAt: now,
  });
}
