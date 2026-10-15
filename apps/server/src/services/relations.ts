import { and, asc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { db, schema, type Executor } from '../db';
import { BadRequestError, NotFoundError } from './errors';
import { notifyIssue } from './events';
import { recordRelation } from './history';
import type { RelationSnapshot } from './history-diff';
import { resolveIssueRef, updateIssueTx } from './issues';
import { canonicalRow, groupRelations, kindFor, type RelationRow } from './relations-group';
import type { AddRelationInput, RemoveRelationInput } from './schemas';

const { issueRelations, issues, teams, workflowStates } = schema;

/**
 * Linear's "Mark as": blocked by / blocking / related / duplicate of. One row per relationship in a
 * canonical direction (`relations-group.ts`), at most one per pair of issues: adding another
 * relation for a pair replaces it. Each add and removal is recorded in both issues' activity.
 * Marking an open issue as a duplicate also cancels it. Both return `ref`'s uuid.
 */
export async function addRelation(input: AddRelationInput, source = 'user') {
  const self = await resolveIssueRef(input.ref);
  const other = await resolveIssueRef(input.otherRef);
  if (self === other) throw new BadRequestError('An issue cannot be related to itself');
  const row = canonicalRow(self, input.kind, other);

  await db.transaction(async (tx) => {
    await lockPair(tx, self, other);
    const shown = await snapshots(tx, [self, other]);
    const [existing] = await pairRows(tx, self, other);
    if (existing && sameRow(existing, row)) return;
    if (existing) {
      await tx.delete(issueRelations).where(eq(issueRelations.id, existing.id));
      await recordBoth(tx, existing, shown, 'removed', source);
    }
    await tx.insert(issueRelations).values({ ...row, source });
    await recordBoth(tx, row, shown, 'added', source);

    if (input.kind === 'duplicateOf') await cancelDuplicate(tx, self, source);
    await notifyIssue(tx, { type: 'upsert', id: self });
    await notifyIssue(tx, { type: 'upsert', id: other });
  });
  return self;
}

export async function removeRelation(input: RemoveRelationInput, source = 'user') {
  const self = await resolveIssueRef(input.ref);
  const other = await resolveIssueRef(input.otherRef);

  await db.transaction(async (tx) => {
    await lockPair(tx, self, other);
    const shown = await snapshots(tx, [self, other]);
    const rows = await pairRows(tx, self, other);
    if (!rows.length) return;
    for (const existing of rows) {
      await tx.delete(issueRelations).where(eq(issueRelations.id, existing.id));
      await recordBoth(tx, existing, shown, 'removed', source);
    }
    await notifyIssue(tx, { type: 'upsert', id: self });
    await notifyIssue(tx, { type: 'upsert', id: other });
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
  source: string,
) {
  for (const issueId of [row.issueId, row.relatedIssueId]) {
    const { kind, other } = kindFor(issueId, row);
    const snapshot: RelationSnapshot = { kind, issueId: other, ...shown.get(other)! };
    await recordRelation(
      ex,
      issueId,
      change === 'added' ? { from: null, to: snapshot } : { from: snapshot, to: null },
      source,
    );
  }
}

/** Linear's: a duplicate that is still open moves to its team's first canceled status. */
async function cancelDuplicate(ex: Executor, issueId: string, source: string) {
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
  if (canceled) await updateIssueTx(ex, issueId, { stateId: canceled.id }, source);
}
