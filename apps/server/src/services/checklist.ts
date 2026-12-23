import { asc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '../db';
import { NotFoundError } from './errors';

const { checklistItems } = schema;

/**
 * The Checklist page: quick checkbox items that aren't issues (no team, status or history).
 * Deleting is permanent.
 */

export const checklistText = z.string().trim().min(1).max(500);

export async function listChecklist() {
  return db
    .select()
    .from(checklistItems)
    .orderBy(asc(checklistItems.createdAt), asc(checklistItems.id));
}

/** The id may be chosen by the caller, so the web can show the item before the server answers. */
export async function addChecklistItem(input: { id?: string; text: string }) {
  const [item] = await db.insert(checklistItems).values(input).onConflictDoNothing().returning();
  // Nothing inserted: a retry of an add that already landed.
  if (item) return item;
  const [existing] = await db.select().from(checklistItems).where(eq(checklistItems.id, input.id!));
  return existing;
}

export async function setChecklistItemDone(id: string, done: boolean) {
  const [item] = await db
    .update(checklistItems)
    .set({ done })
    .where(eq(checklistItems.id, id))
    .returning();
  if (!item) throw new NotFoundError('That item no longer exists');
  return item;
}

export async function updateChecklistItem(id: string, text: string) {
  const [item] = await db
    .update(checklistItems)
    .set({ text })
    .where(eq(checklistItems.id, id))
    .returning();
  if (!item) throw new NotFoundError('That item no longer exists');
  return item;
}

/** Ids rather than "everything done", so only what the owner could see is removed. */
export async function removeChecklistItems(ids: string[]) {
  if (ids.length) await db.delete(checklistItems).where(inArray(checklistItems.id, ids));
}
