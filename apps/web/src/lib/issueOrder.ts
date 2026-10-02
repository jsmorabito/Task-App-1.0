import type { IssueListItem } from './trpc';

// How the date views (week board, month, Upcoming list) order a day's issues.

export const isOpen = (issue: IssueListItem) =>
  issue.state.type !== 'completed' && issue.state.type !== 'canceled';

// sortOrder 0 means "never placed" (see schema.ts): those cards go after the placed ones.
const placedKey = (i: IssueListItem) => (i.sortOrder === 0 ? Infinity : i.sortOrder);
const priorityRank = (p: number) => (p === 0 ? 5 : p);

/** Open cards first; then the manual order; unplaced cards by priority (urgent first), then age. */
export function byManualOrder(a: IssueListItem, b: IssueListItem) {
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
