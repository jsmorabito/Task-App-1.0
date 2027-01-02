import { compareTargets, fuzzyEnd, isOverdue } from '@task-app/shared/fuzzy-date';
import type { IssueListItem } from './trpc';

// How the date views (week board, month, Upcoming list) order a day's issues.

/** What the orderings read of an issue. */
type Ordered = Pick<IssueListItem, 'sortOrder' | 'priority' | 'number'> & {
  state: Pick<IssueListItem['state'], 'type'>;
};

/** An open issue whose due date has passed (due today isn't overdue). */
export const isPastDue = (
  issue: { dueDate: string | null; state: Pick<IssueListItem['state'], 'type'> },
  today: string,
) => !!issue.dueDate && issue.dueDate < today && isOpen(issue);

export const isOpen = (issue: { state: Pick<IssueListItem['state'], 'type'> }) =>
  issue.state.type !== 'completed' && issue.state.type !== 'canceled';

// sortOrder 0 means "never placed" (see schema.ts): those cards go after the placed ones.
const placedKey = (i: Ordered) => (i.sortOrder === 0 ? Infinity : i.sortOrder);
const priorityRank = (p: number) => (p === 0 ? 5 : p);

/** Open cards first; then the manual order; unplaced cards by priority (urgent first), then age. */
export function byManualOrder(a: Ordered, b: Ordered) {
  const [ka, kb] = [placedKey(a), placedKey(b)];
  return (
    Number(isOpen(b)) - Number(isOpen(a)) ||
    (ka === kb ? 0 : ka < kb ? -1 : 1) ||
    priorityRank(a.priority) - priorityRank(b.priority) ||
    a.number - b.number
  );
}

/** For read-only lists of mixed days (Overdue): by how late things are instead. */
export const byDueDate = (a: IssueListItem, b: IssueListItem) =>
  (a.dueDate ?? '').localeCompare(b.dueDate ?? '') ||
  priorityRank(a.priority) - priorityRank(b.priority) ||
  a.number - b.number;

/** What `upcomingGroups` reads of an issue. */
type Dated = Ordered & Pick<IssueListItem, 'dueDate' | 'targetDate'>;

export type UpcomingGroup<T> =
  | { kind: 'overdue'; key: 'overdue'; issues: T[] }
  | { kind: 'day'; key: string; date: string; issues: T[] }
  | { kind: 'target'; key: string; target: string; issues: T[] };

/**
 * The Upcoming list: open issues by when. Overdue first (a due date before today, or — with no due
 * date — a target whose whole period has ended), then one group per due day, then issues with only a
 * target, one group per target period ordered by its last day. A due date always wins over a target.
 */
export function upcomingGroups<T extends Dated>(issues: T[], today: string): UpcomingGroup<T>[] {
  const open = issues.filter(isOpen);
  const overdue: T[] = [];
  const byDay = new Map<string, T[]>();
  const byTarget = new Map<string, T[]>();
  for (const issue of open) {
    if (issue.dueDate) {
      if (issue.dueDate < today) overdue.push(issue);
      else byDay.set(issue.dueDate, [...(byDay.get(issue.dueDate) ?? []), issue]);
    } else if (issue.targetDate) {
      if (isOverdue(issue.targetDate, today)) overdue.push(issue);
      else byTarget.set(issue.targetDate, [...(byTarget.get(issue.targetDate) ?? []), issue]);
    }
  }
  const lateness = (i: T) => i.dueDate ?? fuzzyEnd(i.targetDate!);
  const groups: UpcomingGroup<T>[] = [];
  if (overdue.length) {
    groups.push({
      kind: 'overdue',
      key: 'overdue',
      issues: overdue.sort(
        (a, b) =>
          lateness(a).localeCompare(lateness(b)) ||
          priorityRank(a.priority) - priorityRank(b.priority) ||
          a.number - b.number,
      ),
    });
  }
  for (const date of [...byDay.keys()].sort()) {
    groups.push({ kind: 'day', key: date, date, issues: byDay.get(date)!.sort(byManualOrder) });
  }
  for (const target of [...byTarget.keys()].sort(compareTargets)) {
    groups.push({
      kind: 'target',
      key: `target:${target}`,
      target,
      issues: byTarget
        .get(target)!
        .sort((a, b) => priorityRank(a.priority) - priorityRank(b.priority) || a.number - b.number),
    });
  }
  return groups;
}
