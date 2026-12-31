import { and, asc, eq, inArray, isNull, notInArray, or, sql } from 'drizzle-orm';
import { db, schema, type Executor } from '../db';
import type { Actor } from './actor';
import { BadRequestError, NotFoundError } from './errors';
import { notifyIssue } from './events';
import { recordRelation } from './history';
import type { RelationSnapshot } from './history-diff';
import { resolveIssueRef, updateIssueTx } from './issues';
import {
  canonicalRow,
  CLOSED_STATE_TYPES,
  groupRelations,
  kindFor,
  pairBlocks,
  type BlockSummary,
  type RelationRow,
} from './relations-group';
import type { AddRelationInput, RemoveRelationInput } from './schemas';

const { issueRelations, issues, teams, workflowStates } = schema;

/**
 * Linear's "Mark as": blocked by / blocking / related / duplicate of. One row per relationship in a
 * canonical direction (`relations-group.ts`), at most one per pair of issues: adding another
 * relation for a pair replaces it. Each add and removal is recorded in both issues' activity.
 * Marking an open issue as a duplicate also cancels it. Both return `ref`'s uuid.
 */
export async function addRelation(input: AddRelationInput, actor: Actor) {
  const self = await resolveIssueRef(input.ref, actor);
  const other = await resolveIssueRef(input.otherRef, actor);
  if (self === other) throw new BadRequestError('An issue cannot be related to itself');
  const row = canonicalRow(self, input.kind, other);

  await db.transaction(async (tx) => {
    await lockPair(tx, self, other);
    const shown = await snapshots(tx, [self, other]);
    const [existing] = await pairRows(tx, self, other);
    if (existing && sameRow(existing, row)) return;
    if (existing) {
      await tx.delete(issueRelations).where(eq(issueRelations.id, existing.id));
      await recordBoth(tx, existing, shown, 'removed', actor);
    }
    await tx.insert(issueRelations).values({ ...row, source: actor.source });
    await recordBoth(tx, row, shown, 'added', actor);

    if (input.kind === 'duplicateOf') await cancelDuplicate(tx, self, actor);
    await notifyIssue(tx, { type: 'upsert', id: self }, actor);
    await notifyIssue(tx, { type: 'upsert', id: other }, actor);
  });
  return self;
}

export async function removeRelation(input: RemoveRelationInput, actor: Actor) {
  const self = await resolveIssueRef(input.ref, actor);
  const other = await resolveIssueRef(input.otherRef, actor);

  await db.transaction(async (tx) => {
    await lockPair(tx, self, other);
    const shown = await snapshots(tx, [self, other]);
    const rows = await pairRows(tx, self, other);
    if (!rows.length) return;
    for (const existing of rows) {
      await tx.delete(issueRelations).where(eq(issueRelations.id, existing.id));
      await recordBoth(tx, existing, shown, 'removed', actor);
    }
    await notifyIssue(tx, { type: 'upsert', id: self }, actor);
    await notifyIssue(tx, { type: 'upsert', id: other }, actor);
  });
  return self;
}

/** An issue's relations from its side, grouped; relations to an issue in the trash are hidden. */
export async function listRelations(ex: Executor, issueId: string) {
  const rows = await ex
    .select()
    .from(issueRelations)
    .where(or(eq(issueRelations.issueId, issueId), eq(issueRelations.relatedIssueId, issueId)))
    .orderBy(asc(issueRelations.createdAt));
  const otherIds = rows.map((r) => kindFor(issueId, r).other);
  const others = otherIds.length
    ? await ex.query.issues.findMany({
        where: and(inArray(issues.id, otherIds), isNull(issues.deletedAt)),
        with: { team: true, state: true },
      })
    : [];
  const byId = new Map(
    others.map((o) => [
      o.id,
      {
        id: o.id,
        identifier: `${o.team.key}-${o.number}`,
        title: o.title,
        state: { name: o.state.name, type: o.state.type },
      },
    ]),
  );
  return groupRelations(
    issueId,
    rows.flatMap((r) => {
      const shown = byId.get(kindFor(issueId, r).other);
      return shown ? [{ ...r, other: shown }] : [];
    }),
  );
}

/** Serializes writes to one pair, so two concurrent adds can't leave it with two relations. */
async function lockPair(ex: Executor, a: string, b: string) {
  const key = [a, b].toSorted().join(':');
  await ex.execute(sql`select pg_advisory_xact_lock(hashtext(${key}))`);
}

function pairRows(ex: Executor, a: string, b: string) {
  return ex
    .select()
    .from(issueRelations)
    .where(
      or(
        and(eq(issueRelations.issueId, a), eq(issueRelations.relatedIssueId, b)),
        and(eq(issueRelations.issueId, b), eq(issueRelations.relatedIssueId, a)),
      ),
    );
}

const sameRow = (a: RelationRow, b: RelationRow) =>
  a.issueId === b.issueId && a.relatedIssueId === b.relatedIssueId && a.type === b.type;

type Shown = Map<string, { identifier: string; title: string }>;

async function snapshots(ex: Executor, ids: string[]): Promise<Shown> {
  const rows = await ex.query.issues.findMany({
    where: inArray(issues.id, ids),
    with: { team: true },
  });
  return new Map(
    rows.map((r) => [r.id, { identifier: `${r.team.key}-${r.number}`, title: r.title }]),
  );
}

/** The relation in each issue's activity, read from that issue's side. */
async function recordBoth(
  ex: Executor,
  row: RelationRow,
  shown: Shown,
  change: 'added' | 'removed',
  actor: Actor,
) {
  for (const issueId of [row.issueId, row.relatedIssueId]) {
    const { kind, other } = kindFor(issueId, row);
    const snapshot: RelationSnapshot = { kind, issueId: other, ...shown.get(other)! };
    await recordRelation(
      ex,
      issueId,
      change === 'added' ? { from: null, to: snapshot } : { from: snapshot, to: null },
      actor,
    );
  }
}

/** Linear's: a duplicate that is still open moves to its team's first canceled status. */
async function cancelDuplicate(ex: Executor, issueId: string, actor: Actor) {
  const [current] = await ex
    .select({ teamId: issues.teamId, type: workflowStates.type })
    .from(issues)
    .innerJoin(workflowStates, eq(workflowStates.id, issues.stateId))
    .where(eq(issues.id, issueId));
  if (!current || current.type === 'completed' || current.type === 'canceled') return;
  const [canceled] = await ex
    .select({ id: workflowStates.id })
    .from(workflowStates)
    .where(and(eq(workflowStates.teamId, current.teamId), eq(workflowStates.type, 'canceled')))
    .orderBy(asc(workflowStates.position))
    .limit(1);
  if (canceled) await updateIssueTx(ex, issueId, { stateId: canceled.id }, actor);
}

/**
 * The blocking relations still in force for `ids` (list rows): both issues open (a blocker that is
 * done or canceled no longer blocks, like Linear) and neither in the trash. Keyed by issue uuid; an
 * issue with none is absent. The ids go as one array parameter, so a long list can't hit
 * Postgres's parameter limit.
 */
export async function openBlocks(ex: Executor, ids: string[]) {
  if (!ids.length) return new Map<string, BlockSummary<BlockingIssue>>();
  const listed = sql`any(${sql.param(ids)}::uuid[])`;
  const rows = await ex
    .select({ blocker: issueRelations.issueId, blocked: issueRelations.relatedIssueId })
    .from(issueRelations)
    .where(
      and(
        eq(issueRelations.type, 'blocks'),
        or(
          sql`${issueRelations.issueId} = ${listed}`,
          sql`${issueRelations.relatedIssueId} = ${listed}`,
        ),
      ),
    )
    .orderBy(asc(issueRelations.createdAt));
  if (!rows.length) return new Map<string, BlockSummary<BlockingIssue>>();
  const found = await ex.query.issues.findMany({
    where: and(
      inArray(issues.id, [...new Set(rows.flatMap((r) => [r.blocker, r.blocked]))]),
      isNull(issues.deletedAt),
      inArray(
        issues.stateId,
        ex
          .select({ id: workflowStates.id })
          .from(workflowStates)
          .where(notInArray(workflowStates.type, [...CLOSED_STATE_TYPES])),
      ),
    ),
    with: { team: true, state: true },
  });
  const open = new Map(
    found.map((i): [string, BlockingIssue] => [
      i.id,
      {
        id: i.id,
        identifier: `${i.team.key}-${i.number}`,
        title: i.title,
        priority: i.priority,
        state: { name: i.state.name, type: i.state.type },
      },
    ]),
  );
  return pairBlocks(rows, open);
}

export type BlockingIssue = {
  id: string;
  identifier: string;
  title: string;
  priority: number;
  state: { name: string; type: (typeof workflowStates.$inferSelect)['type'] };
};
