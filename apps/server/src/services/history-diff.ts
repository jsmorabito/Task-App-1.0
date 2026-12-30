/**
 * Pure part of the issue history: what changed between two snapshots of an issue. Kept apart from
 * `history.ts` (which touches the database) so it can be unit-tested without one.
 *
 * `from`/`to` per field (display snapshots, never ids):
 * - `title`: string → string
 * - `description`: null → null (Linear only says "updated the description")
 * - `status`: { name, type } → { name, type }
 * - `priority`: number → number (0 none … 4 low)
 * - `assignee`: { name, kind } | null
 * - `dueDate`: 'YYYY-MM-DD' | null
 * - `dueTime`: 'HH:mm' | null
 * - `target`: a fuzzy-date token ('2026-Q4') | null
 * - `project`, `milestone`: { name } | null
 * - `labels`: null → { added: string[], removed: string[] }
 * - `team`: { key, name, identifier } → { key, name, identifier } — the identifiers are what let an
 *   old one (`TSK-12`) still find the issue after a move (`resolveIssueId`)
 * - `created`: null → null
 * - `link` (written by `recordLink`, not diffed): null → { url, title, iconUrl } (linked) or back (removed)
 * - `relation` (written by `recordRelation`, not diffed): null → { kind, issueId, identifier, title }
 *   (added) or back (removed); `kind` reads from this issue's side ('blockedBy' on the blocked one)
 */

export type StateSnapshot = { name: string; type: string };
export type NamedSnapshot = { name: string } | null;

export type RelationSnapshot = {
  kind: 'blockedBy' | 'blocking' | 'related' | 'duplicateOf' | 'duplicates';
  issueId: string;
  identifier: string;
  title: string;
};

export type TeamSnapshot = { key: string; name: string; identifier: string };

export type IssueSnapshot = {
  team: TeamSnapshot;
  title: string;
  description: string | null;
  status: StateSnapshot;
  priority: number;
  // Rows from before accounts say 'owner' for the one person there was; the web reads it as 'person'.
  assignee: { name: string; kind: 'person' | 'agent' } | null;
  dueDate: string | null;
  dueTime: string | null;
  /** The target as a token (`2026-Q4`), so the timeline reads the same whatever is stored. */
  target: string | null;
  project: NamedSnapshot;
  milestone: NamedSnapshot;
  labels: string[];
};

export type HistoryField =
  | 'created'
  | 'title'
  | 'description'
  | 'status'
  | 'priority'
  | 'assignee'
  | 'dueDate'
  | 'dueTime'
  | 'target'
  | 'project'
  | 'milestone'
  | 'labels'
  | 'team'
  | 'deleted'
  | 'restored'
  | 'link';

/** A resource as the timeline shows it (the title, else the URL, after the page's icon). */
export type LinkSnapshot = { url: string; title: string | null; iconUrl: string | null };

export type HistoryEntry = { field: HistoryField; from: unknown; to: unknown };

/** In timeline order: a team move first (it changes the identifier), then the status, like
 * Linear, then the rest of the properties. */
export function diffSnapshots(before: IssueSnapshot, after: IssueSnapshot): HistoryEntry[] {
  const out: HistoryEntry[] = [];
  if (before.team.identifier !== after.team.identifier) {
    out.push({ field: 'team', from: before.team, to: after.team });
  }
  if (before.status.name !== after.status.name || before.status.type !== after.status.type) {
    out.push({ field: 'status', from: before.status, to: after.status });
  }
  if (before.title !== after.title) {
    out.push({ field: 'title', from: before.title, to: after.title });
  }
  if ((before.description ?? '') !== (after.description ?? '')) {
    out.push({ field: 'description', from: null, to: null });
  }
  if (before.priority !== after.priority) {
    out.push({ field: 'priority', from: before.priority, to: after.priority });
  }
  if (
    before.assignee?.name !== after.assignee?.name ||
    before.assignee?.kind !== after.assignee?.kind
  ) {
    out.push({ field: 'assignee', from: before.assignee, to: after.assignee });
  }
  if (before.dueDate !== after.dueDate) {
    out.push({ field: 'dueDate', from: before.dueDate, to: after.dueDate });
  }
  // Suppressed when the due date itself was cleared: "removed the due date" already says it.
  if (before.dueTime !== after.dueTime && after.dueDate !== null) {
    out.push({ field: 'dueTime', from: before.dueTime, to: after.dueTime });
  }
  if (before.target !== after.target) {
    out.push({ field: 'target', from: before.target, to: after.target });
  }
  if (before.project?.name !== after.project?.name) {
    out.push({ field: 'project', from: before.project, to: after.project });
  }
  if (before.milestone?.name !== after.milestone?.name) {
    out.push({ field: 'milestone', from: before.milestone, to: after.milestone });
  }
  const added = after.labels.filter((l) => !before.labels.includes(l));
  const removed = before.labels.filter((l) => !after.labels.includes(l));
  if (added.length || removed.length) {
    out.push({ field: 'labels', from: null, to: { added, removed } });
  }
  return out;
}

/** Two values of one field are the same (so a coalesced change that was undone disappears). */
export const sameValue = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
