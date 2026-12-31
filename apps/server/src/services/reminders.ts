import { and, eq, gt, sql } from 'drizzle-orm';
import { db, schema, type Executor } from '../db';
import type { PersonActor } from './actor';
import { BadRequestError } from './errors';
import { resolveIssueRef } from './issues';
import type { PersonScope, Viewer } from './scope';

const { issueReminders } = schema;

/**
 * Linear's "Remind me": at the chosen time the issue lands in that person's inbox ("You asked to be reminded
 * about this issue"). Nothing runs at that moment — `listInbox()` derives the event from rows whose
 * `remind_at` has passed, so a reminder that came due while the server was down still shows up.
 * Someone has at most one *pending* reminder per issue: setting a new one replaces it. Nobody else sees it. Past ones are kept,
 * because they are the inbox events.
 */

const pending = (issueId: string, userId: string) =>
  and(
    eq(issueReminders.issueId, issueId),
    eq(issueReminders.userId, userId),
    gt(issueReminders.remindAt, sql`now()`),
  );

/** The person's reminder on the issue that hasn't come due yet, or null. */
export async function pendingReminder(ex: Executor, issueId: string, { userId }: Viewer) {
  if (!userId) return null;
  const [row] = await ex
    .select({
      id: issueReminders.id,
      remindAt: issueReminders.remindAt,
      source: issueReminders.source,
    })
    .from(issueReminders)
    .where(pending(issueId, userId))
    .limit(1);
  return row ?? null;
}

/** Set (or reschedule) the person's reminder on an issue. `remindAt` must be in the future. */
export async function setReminder(ref: string, remindAt: Date, actor: PersonActor) {
  if (Number.isNaN(remindAt.getTime())) throw new BadRequestError('Invalid reminder time');
  if (remindAt.getTime() <= Date.now()) {
    throw new BadRequestError('A reminder must be in the future');
  }
  const issueId = await resolveIssueRef(ref, actor);
  return db.transaction(async (tx) => {
    await deletePending(tx, issueId, actor);
    const [row] = await tx
      .insert(issueReminders)
      .values({ issueId, userId: actor.userId, remindAt, source: actor.source })
      .returning({
        id: issueReminders.id,
        remindAt: issueReminders.remindAt,
        source: issueReminders.source,
      });
    return row!;
  });
}

/** Cancel the person's pending reminder on an issue, if any. Ones that already came due stay in the inbox. */
export async function clearReminder(ref: string, who: PersonScope) {
  const issueId = await resolveIssueRef(ref, who);
  await deletePending(db, issueId, who);
}

const deletePending = (ex: Executor, issueId: string, { userId }: PersonScope) =>
  ex.delete(issueReminders).where(pending(issueId, userId));
