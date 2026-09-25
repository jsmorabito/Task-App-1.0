// Pure pieces of the project Activity feed (no database), so they can be unit-tested.

/** The FEED_LIMIT most recent entries are returned. */
export const FEED_LIMIT = 200;

/** Percent of a project's non-canceled issues that are completed, whole number; nothing to do = 0. */
export function progressPercent(completed: number, total: number): number {
  return total > 0 ? Math.round((completed / total) * 100) : 0;
}

/**
 * What a new update records about progress: the current percent, plus the previous update's percent
 * and time copied onto it (not joined later), so the delta survives deleting that earlier update.
 * The first update of a project has no previous.
 */
export function updateSnapshot(
  progress: number,
  previous: { progress: number; createdAt: Date } | undefined,
) {
  return {
    progress,
    previousProgress: previous?.progress ?? null,
    previousAt: previous?.createdAt ?? null,
  };
}

type Row = { id: string; createdAt: Date };

/** Comments and updates as one list, newest first, capped at `limit`. */
export function mergeFeed<C extends Row, U extends Row>(
  comments: C[],
  updates: U[],
  limit = FEED_LIMIT,
) {
  return [
    ...comments.map((row) => ({ kind: 'comment' as const, id: row.id, at: row.createdAt, row })),
    ...updates.map((row) => ({ kind: 'update' as const, id: row.id, at: row.createdAt, row })),
  ]
    .sort((a, b) => b.at.getTime() - a.at.getTime())
    .slice(0, limit);
}
