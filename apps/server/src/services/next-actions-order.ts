// Pure pieces of Next actions (no database), so the ordering can be unit-tested.

import { startsAfter } from '@task-app/shared/fuzzy-date';

/** What the ordering looks at for one eligible (unstarted or started) issue of a project. */
export type Candidate = {
  stateType: 'unstarted' | 'started';
  /** The milestone's place in the project's manual order; null = no milestone. */
  milestoneOrder: number | null;
  milestoneCreatedAt: Date | null;
  /** Linear's: 0 none, 1 urgent … 4 low. */
  priority: number;
  /** YYYY-MM-DD; null = no due date. */
  dueDate: string | null;
  number: number;
  id: string;
};

/**
 * Which of two issues comes first as a project's next action: started before unstarted, then
 * milestone order (no milestone last), priority (none last), due date (none last), issue number,
 * and the id as a final tie-break (numbers are only unique per team).
 */
export function nextActionOrder(a: Candidate, b: Candidate): number {
  return (
    rank(a.stateType === 'started' ? 0 : 1, b.stateType === 'started' ? 0 : 1) ||
    nullsLast(a.milestoneOrder, b.milestoneOrder) ||
    nullsLast(a.milestoneCreatedAt?.getTime() ?? null, b.milestoneCreatedAt?.getTime() ?? null) ||
    rank(a.priority || 5, b.priority || 5) ||
    nullsLast(a.dueDate, b.dueDate) ||
    rank(a.number, b.number) ||
    rank(a.id, b.id)
  );
}

/**
 * Parked: an unstarted issue whose target period hasn't begun (`today` is a local `YYYY-MM-DD`). It
 * isn't a next action until the period starts; a started issue is never parked.
 */
export function isParked(
  issue: { stateType: 'unstarted' | 'started'; target: string | null },
  today: string,
): boolean {
  return issue.stateType === 'unstarted' && !!issue.target && startsAfter(issue.target, today);
}

/** The first candidate by `nextActionOrder`, or null for none. */
export function pickNextAction<T extends Candidate>(candidates: T[]): T | null {
  let best: T | null = null;
  for (const c of candidates) if (!best || nextActionOrder(c, best) < 0) best = c;
  return best;
}

function rank<T extends number | string>(a: T, b: T) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function nullsLast<T extends number | string>(a: T | null, b: T | null) {
  if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1;
  return rank(a, b);
}
