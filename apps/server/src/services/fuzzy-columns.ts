// Fuzzy dates at the service boundary: the API speaks tokens (`2026-Q4`), the tables store an anchor
// date plus a resolution — a start on its period's first day, a target on its last — so SQL sorts
// and compares plain dates (see `@task-app/shared/fuzzy-date`).
import {
  fuzzyEnd,
  fuzzyResolution,
  fuzzyStart,
  toToken,
  type Resolution,
} from '@task-app/shared/fuzzy-date';
import { BadRequestError } from './errors';

export const startColumns = (token: string | null) =>
  token
    ? { startDate: fuzzyStart(token), startResolution: fuzzyResolution(token) }
    : { startDate: null, startResolution: 'day' as const };

export const targetColumns = (token: string | null) =>
  token
    ? { targetDate: fuzzyEnd(token), targetResolution: fuzzyResolution(token) }
    : { targetDate: null, targetResolution: 'day' as const };

/** An anchor column + its resolution, back to the token. */
export const tokenOf = (date: string | null, resolution: Resolution) =>
  date && toToken(date, resolution);

type Dated = {
  targetDate: string | null;
  targetResolution: Resolution;
  startDate?: string | null;
  startResolution?: Resolution;
};

/** A row read from `projects`, `initiatives` or `issues`, with its date columns as tokens. */
export function presentDates<T extends Dated>(row: T): T {
  const out = { ...row, targetDate: tokenOf(row.targetDate, row.targetResolution) };
  if (row.startDate !== undefined && row.startResolution) {
    out.startDate = tokenOf(row.startDate, row.startResolution);
  }
  return out;
}

/** Rejects a start date whose period begins after the target's ends (same period is fine). */
export function assertDateRange(
  start: string | null | undefined,
  target: string | null | undefined,
) {
  if (start && target && fuzzyStart(start) > fuzzyEnd(target)) {
    throw new BadRequestError('The start date must not be after the target date');
  }
}
