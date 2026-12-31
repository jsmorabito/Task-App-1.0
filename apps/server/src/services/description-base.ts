import { ConflictError } from './errors';

/**
 * What the web's editors send with a description: the saved text the edit started from. Text saved by
 * somebody else meanwhile is then never overwritten unseen. Left out (Claude, connectors, "Keep mine"),
 * the last write wins.
 */
export type WithDescriptionBase<T> = T & { descriptionBase?: string | null };

/** `saved` is the row's description, read under a lock; `what` names it in the message. */
export function assertDescriptionBase(
  patch: WithDescriptionBase<{ description?: string | null }>,
  saved: string | null,
  what: string,
) {
  if (patch.description === undefined || patch.descriptionBase === undefined) return;
  const now = saved ?? '';
  if (now === (patch.descriptionBase ?? '') || now === (patch.description ?? '')) return;
  throw new ConflictError(`Someone else changed the description of ${what}`);
}
