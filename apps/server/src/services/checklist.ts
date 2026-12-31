import { and, asc, eq, getTableColumns, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '../db';
import { BadRequestError, NotFoundError } from './errors';
import type { Scope } from './scope';
import { inWorkspace } from './scoped';

const { checklistItems } = schema;

/**
 * The Checklist page: quick checkbox items that aren't issues (no team, status or history).
 * Deleting is permanent.
 */

export const checklistText = z.string().trim().min(1).max(500);

/** What the API returns: not the workspace, which the caller is in already. */
const { workspaceId: _workspaceId, ...columns } = getTableColumns(checklistItems);

export async function listChecklist(scope: Scope) {
  return db
    .select(columns)
    .from(checklistItems)
    .where(inWorkspace(checklistItems, scope))
    .orderBy(asc(checklistItems.createdAt), asc(checklistItems.id));
}

/** The id may be chosen by the caller, so the web can show the item before the server answers. */
export async function addChecklistItem(input: { id?: string; text: string }, scope: Scope) {
  const [item] = await db
    .insert(checklistItems)
    .values({ ...input, workspaceId: scope.workspaceId })
    .onConflictDoNothing()
    .returning(columns);
  // Nothing inserted: a retry of an add that already landed.
  if (item) return item;
  const [existing] = await db
    .select(columns)
    .from(checklistItems)
    .where(and(eq(checklistItems.id, input.id!), inWorkspace(checklistItems, scope)));
  if (!existing) throw new BadRequestError('That id is taken');
  return existing;
}

export async function setChecklistItemDone(id: string, done: boolean, scope: Scope) {
  const [item] = await db
    .update(checklistItems)
    .set({ done })
    .where(and(eq(checklistItems.id, id), inWorkspace(checklistItems, scope)))
    .returning(columns);
  if (!item) throw new NotFoundError('That item no longer exists');
  return item;
}

export async function updateChecklistItem(id: string, text: string, scope: Scope) {
  const [item] = await db
    .update(checklistItems)
    .set({ text })
    .where(and(eq(checklistItems.id, id), inWorkspace(checklistItems, scope)))
    .returning(columns);
  if (!item) throw new NotFoundError('That item no longer exists');
  return item;
}

/** Ids rather than "everything done", so only what the owner could see is removed. */
export async function removeChecklistItems(ids: string[], scope: Scope) {
  if (ids.length)
    await db
      .delete(checklistItems)
      .where(and(inArray(checklistItems.id, ids), inWorkspace(checklistItems, scope)));
}
