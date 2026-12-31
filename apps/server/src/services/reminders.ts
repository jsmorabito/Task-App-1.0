import { and, eq, gt, sql } from 'drizzle-orm';
import { db, schema, type Executor } from '../db';
import type { Actor } from './actor';
import { BadRequestError } from './errors';
import { resolveIssueRef } from './issues';
import type { Scope } from './scope';

const { issueReminders } = schema;

/**
 * Linear's "Remind me": at the chosen time the issue lands in the inbox ("You asked to be reminded
 * about this issue"). Nothing runs at that moment — `listInbox()` derives the event from rows whose
 * `remind_at` has passed, so a reminder that came due while the server was down still shows up.
 * An issue has at most one *pending* reminder: setting a new one replaces it. Past ones are kept,
 * because they are the inbox events.
 */

/** The issue's reminder that hasn't come due yet, or null. */
export async function pendingReminder(ex: Executor, issueId: string) {
  const [row] = await ex
    .select({
      id: issueReminders.id,
      remindAt: issueReminders.remindAt,
      source: issueReminders.source,
    })
    .from(issueReminders)
    .where(and(eq(issueReminders.issueId, issueId), gt(issueReminders.remindAt, sql`now()`)))
    .limit(1);
  return row ?? null;
}

/** Set (or reschedule) the issue's reminder. `remindAt` must be in the future. */
export async function setReminder(ref: string, remindAt: Date, actor: Actor) {
  if (Number.isNaN(remindAt.getTime())) throw new BadRequestError('Invalid reminder time');
  if (remindAt.getTime() <= Date.now()) {
    throw new BadRequestError('A reminder must be in the future');
  }
  const issueId = await resolveIssueRef(ref, actor);
  return db.transaction(async (tx) => {
    await deletePending(tx, issueId);
    const [row] = await tx
      .insert(issueReminders)
      .values({ issueId, remindAt, source: actor.source })
      .returning({
        id: issueReminders.id,
        remindAt: issueReminders.remindAt,
        source: issueReminders.source,
      });
    return row!;
  });
}

/** Cancel the issue's pending reminder, if any. Ones that already came due stay in the inbox. */
export async function clearReminder(ref: string, scope: Scope) {
  const issueId = await resolveIssueRef(ref, scope);
  await deletePending(db, issueId);
}

const deletePending = (ex: Executor, issueId: string) =>
  ex
    .delete(issueReminders)
    .where(and(eq(issueReminders.issueId, issueId), gt(issueReminders.remindAt, sql`now()`)));
