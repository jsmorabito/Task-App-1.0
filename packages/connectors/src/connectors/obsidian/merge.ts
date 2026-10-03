import type { IssuePatch } from '../../types';
import type { NoteFields, Snapshot } from './note';

export const FIELDS = [
  'title',
  'description',
  'status',
  'priority',
  'dueDate',
  'targetDate',
  'labels',
] as const;
export type Field = (typeof FIELDS)[number];

function equal(field: Field, a: unknown, b: unknown): boolean {
  if (field === 'status') return String(a).toLowerCase() === String(b).toLowerCase();
  if (field === 'labels') return JSON.stringify(a) === JSON.stringify(b);
  return a === b;
}

/**
 * Three-way, per-field merge of the app's issue and its note, against `base` — what both looked
 * like at the last sync. Whichever side changed a field wins it; if both changed it, the more
 * recently modified side wins. With no base (first sync of an existing pair) it is timestamps only.
 *
 * A field the note doesn't mention is "no opinion", so the app's value stands.
 */
export function merge3(
  base: Snapshot | null,
  db: Snapshot,
  file: NoteFields,
  dbTime: number,
  fileTime: number,
): Snapshot {
  // A base saved before targets existed has none.
  if (base) base = { ...base, targetDate: base.targetDate ?? '' };
  const merged: Snapshot = { ...db, labels: [...db.labels] };
  const fileIsNewer = fileTime > dbTime;

  for (const field of FIELDS) {
    const fileValue = file[field];
    if (fileValue === undefined || equal(field, db[field], fileValue)) continue;

    let fileWins: boolean;
    if (base === null) {
      fileWins = fileIsNewer;
    } else {
      const dbChanged = !equal(field, base[field], db[field]);
      const fileChanged = !equal(field, base[field], fileValue);
      fileWins = !dbChanged ? true : !fileChanged ? false : fileIsNewer;
    }
    if (fileWins) Object.assign(merged, { [field]: fileValue });
  }
  return merged;
}

/** The changes needed to turn `db` into `merged`, or null when there are none. */
export function patchFrom(db: Snapshot, merged: Snapshot): IssuePatch | null {
  const patch: IssuePatch = {};
  if (merged.title !== db.title) patch.title = merged.title;
  if (merged.description !== db.description) patch.description = merged.description || null;
  if (!equal('status', merged.status, db.status)) patch.status = merged.status;
  if (merged.priority !== db.priority) patch.priority = merged.priority;
  if (merged.dueDate !== db.dueDate) patch.dueDate = merged.dueDate || null;
  if (merged.targetDate !== db.targetDate) patch.targetDate = merged.targetDate || null;
  if (!equal('labels', merged.labels, db.labels)) patch.labels = merged.labels;
  return Object.keys(patch).length > 0 ? patch : null;
}
