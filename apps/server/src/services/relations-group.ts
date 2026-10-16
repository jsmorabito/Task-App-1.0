/**
 * Pure part of issue relations: how a relation as the user says it ("A is blocked by B") maps to
 * the one row stored for it, and how an issue's rows read back from its side. Kept apart from
 * `relations.ts` (which touches the database) so it can be unit-tested without one.
 *
 * Rows are canonical, one per pair:
 * - `blocks`: `issueId` blocks `relatedIssueId`
 * - `duplicate`: `issueId` is a duplicate of `relatedIssueId`
 * - `related`: symmetric, stored with the smaller uuid as `issueId`
 */

export const RELATION_KINDS = ['blockedBy', 'blocking', 'related', 'duplicateOf'] as const;
/** A relation from one issue's point of view. `duplicates` = others marked duplicates of it. */
export type RelationKind = (typeof RELATION_KINDS)[number] | 'duplicates';
export type RelationType = 'blocks' | 'duplicate' | 'related';

export type RelationRow = { issueId: string; relatedIssueId: string; type: RelationType };

/** The stored row for "`self` <kind> `other`". */
export function canonicalRow(
  self: string,
  kind: (typeof RELATION_KINDS)[number],
  other: string,
): RelationRow {
  switch (kind) {
    case 'blockedBy':
      return { issueId: other, relatedIssueId: self, type: 'blocks' };
    case 'blocking':
      return { issueId: self, relatedIssueId: other, type: 'blocks' };
    case 'duplicateOf':
      return { issueId: self, relatedIssueId: other, type: 'duplicate' };
    case 'related':
      return self < other
        ? { issueId: self, relatedIssueId: other, type: 'related' }
        : { issueId: other, relatedIssueId: self, type: 'related' };
  }
}

/** How `row` reads from `self`'s side, and which issue is on the other end. */
export function kindFor(self: string, row: RelationRow): { kind: RelationKind; other: string } {
  const mine = row.issueId === self;
  const other = mine ? row.relatedIssueId : row.issueId;
  switch (row.type) {
    case 'blocks':
      return { kind: mine ? 'blocking' : 'blockedBy', other };
    case 'duplicate':
      return { kind: mine ? 'duplicateOf' : 'duplicates', other };
    case 'related':
      return { kind: 'related', other };
  }
}

export type RelationGroups<T> = Record<RelationKind, T[]>;

/** An issue's relations grouped from its side, in the order given. */
export function groupRelations<T>(
  self: string,
  rows: (RelationRow & { other: T })[],
): RelationGroups<T> {
  const groups: RelationGroups<T> = {
    blockedBy: [],
    blocking: [],
    related: [],
    duplicateOf: [],
    duplicates: [],
  };
  for (const row of rows) groups[kindFor(self, row).kind].push(row.other);
  return groups;
}

/** A blocker in a done or canceled status no longer blocks (Linear's rule for the row chips). */
export const CLOSED_STATE_TYPES = ['completed', 'canceled'] as const;

export type BlockSummary<T> = { blockedBy: T[]; blocking: T[] };

/**
 * Each issue's blocked-by / blocking lists from `blocks` rows (`blocker` blocks `blocked`), in row
 * order. `open` holds the issues that count (open, untrashed); a row with either end missing from
 * it is skipped, so it shows on neither side.
 */
export function pairBlocks<T>(
  rows: { blocker: string; blocked: string }[],
  open: Map<string, T>,
): Map<string, BlockSummary<T>> {
  const result = new Map<string, BlockSummary<T>>();
  const entry = (id: string) => {
    let summary = result.get(id);
    if (!summary) result.set(id, (summary = { blockedBy: [], blocking: [] }));
    return summary;
  };
  for (const { blocker, blocked } of rows) {
    const a = open.get(blocker);
    const b = open.get(blocked);
    if (!a || !b) continue;
    entry(blocker).blocking.push(b);
    entry(blocked).blockedBy.push(a);
  }
  return result;
}
