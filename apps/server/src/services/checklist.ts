import { and, asc, eq, getTableColumns, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '../db';
import { BadRequestError, NotFoundError } from './errors';
import type { PersonScope } from './scope';
import { ofPerson } from './scoped';

const { checklistItems } = schema;

/**
 * The Checklist page: quick checkbox items that aren't issues (no team, status or history).
 * Each person has their own.
 * Deleting is permanent.
 */

export const checklistText = z.string().trim().min(1).max(500);

/** What the API returns: not whose they are, which is always the caller. */
const { workspaceId: _workspaceId, userId: _userId, ...columns } = getTableColumns(checklistItems);

export async function listChecklist(who: PersonScope) {
  return db
    .select(columns)
    .from(checklistItems)
    .where(ofPerson(checklistItems, who))
    .orderBy(asc(checklistItems.createdAt), asc(checklistItems.id));
}

/** The id may be chosen by the caller, so the web can show the item before the server answers. */
export async function addChecklistItem(input: { id?: string; text: string }, who: PersonScope) {
  const [item] = await db
    .insert(checklistItems)
    .values({ ...input, workspaceId: who.workspaceId, userId: who.userId })
    .onConflictDoNothing()
    .returning(columns);
  // Nothing inserted: a retry of an add that already landed.
  if (item) return item;
  const [existing] = await db
    .select(columns)
    .from(checklistItems)
    .where(and(eq(checklistItems.id, input.id!), ofPerson(checklistItems, who)));
  if (!existing) throw new BadRequestError('That id is taken');
  return existing;
}

export async function setChecklistItemDone(id: string, done: boolean, who: PersonScope) {
  const [item] = await db
    .update(checklistItems)
    .set({ done })
    .where(and(eq(checklistItems.id, id), ofPerson(checklistItems, who)))
    .returning(columns);
  if (!item) throw new NotFoundError('That item no longer exists');
  return item;
}

export async function updateChecklistItem(id: string, text: string, who: PersonScope) {
  const [item] = await db
    .update(checklistItems)
    .set({ text })
    .where(and(eq(checklistItems.id, id), ofPerson(checklistItems, who)))
    .returning(columns);
  if (!item) throw new NotFoundError('That item no longer exists');
  return item;
}

/** Ids rather than "everything done", so only what the person could see is removed. */
export async function removeChecklistItems(ids: string[], who: PersonScope) {
  if (ids.length)
    await db
      .delete(checklistItems)
      .where(and(inArray(checklistItems.id, ids), ofPerson(checklistItems, who)));
}
