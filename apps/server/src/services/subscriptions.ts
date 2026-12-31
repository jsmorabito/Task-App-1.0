import { mentionedPeople } from '@task-app/shared/mentions';
import { and, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm';
import { db, schema, type Executor } from '../db';
import type { Actor } from './actor';
import { BadRequestError } from './errors';
import { resolveIssueRef } from './issues';
import type { PersonScope, Viewer } from './scope';

const { assignees, comments, issueHistory, issues, issueSubscriptions, memberships } = schema;

/**
 * Who follows which issue: a person's inbox (services/inbox.ts) shows the activity on the issues they are
 * subscribed to. Creating an issue, being assigned to it or commenting on it subscribes, also when Claude
 * does it for them. Those only ever add a row, so an explicit unsubscribe holds until they subscribe again
 * — or are mentioned in a comment, which asks for them by name.
 */

/** From when on activity is news to them: null = all of it. */
type Since = Date | SQL<Date> | null;

async function subscribe(ex: Executor, issueId: string, userId: string, since: Since) {
  await ex.insert(issueSubscriptions).values({ issueId, userId, since }).onConflictDoNothing();
}

/** Whoever it was created for; an issue nobody made (a webhook, a recurring one) is the owner's to see. */
export async function subscribeCreator(ex: Executor, issueId: string, actor: Actor) {
  let userId = actor.userId;
  if (!userId) {
    const [owner] = await ex
      .select({ id: memberships.userId })
      .from(memberships)
      .where(and(eq(memberships.workspaceId, actor.workspaceId), eq(memberships.role, 'owner')));
    userId = owner?.id ?? null;
  }
  if (userId) await subscribe(ex, issueId, userId, null);
}

/** The person given an issue (an agent has no inbox). `since`: when, so the assignment is news. */
export async function subscribeAssignee(
  ex: Executor,
  issueId: string,
  assigneeId: string,
  since: Since,
) {
  const [assignee] = await ex
    .select({ userId: assignees.userId })
    .from(assignees)
    .where(eq(assignees.id, assigneeId));
  if (assignee?.userId) await subscribe(ex, issueId, assignee.userId, since);
}

/**
 * For an assignment by a triage rule, which is no news itself: whatever brought the issue to the rule is
 * (it was created, or moved into triage), so the person finds it in their inbox.
 */
export const beforeTheRule = (issueId: string) =>
  sql<Date>`(select max(${issueHistory.createdAt}) from ${issueHistory} where ${issueHistory.issueId} = ${issueId} and ${issueHistory.source} <> 'triage-rule')`;

/** The people a comment mentions, if they are in the issue's workspace: from this comment on. */
async function subscribeMentioned(
  ex: Executor,
  issueId: string,
  body: string,
  author: string | null | undefined,
  at: Date,
) {
  const ids = mentionedPeople(body);
  if (!ids.length) return;
  const people = await ex
    .select({ userId: memberships.userId })
    .from(assignees)
    .innerJoin(issues, and(eq(issues.id, issueId), eq(issues.workspaceId, assignees.workspaceId)))
    .innerJoin(
      memberships,
      and(
        eq(memberships.workspaceId, assignees.workspaceId),
        eq(memberships.userId, assignees.userId),
        isNull(memberships.deactivatedAt),
      ),
    )
    .where(and(inArray(assignees.id, ids), eq(assignees.kind, 'person')));
  for (const { userId } of people) {
    if (userId === author) continue;
    await ex
      .insert(issueSubscriptions)
      .values({ issueId, userId, since: at })
      .onConflictDoUpdate({
        target: [issueSubscriptions.issueId, issueSubscriptions.userId],
        set: { subscribed: true, since: at },
        setWhere: eq(issueSubscriptions.subscribed, false),
      });
  }
}

const MAX_COMMENT = 100_000;

/** Adds a comment and subscribes its author and who it mentions, in one go (a savepoint when `ex` is a transaction). */
export async function insertComment(ex: Executor, values: typeof comments.$inferInsert) {
  if (values.body.length > MAX_COMMENT) {
    throw new BadRequestError(
      `A comment is at most ${MAX_COMMENT.toLocaleString('en')} characters`,
    );
  }
  return ex.transaction(async (tx) => {
    // The server's clock, like the history and the inbox's marks it is compared with: the database's
    // may be a little off.
    const at = new Date();
    const [comment] = await tx
      .insert(comments)
      .values({ ...values, createdAt: at })
      .returning();
    // The same moment as the comment's, so one Claude wrote for them is in their inbox.
    if (values.userId) await subscribe(tx, values.issueId, values.userId, at);
    await subscribeMentioned(tx, values.issueId, values.body, values.userId, at);
    return comment!;
  });
}

export async function isSubscribed(ex: Executor, issueId: string, { userId }: Viewer) {
  if (!userId) return false;
  const [row] = await ex
    .select({ subscribed: issueSubscriptions.subscribed })
    .from(issueSubscriptions)
    .where(and(eq(issueSubscriptions.issueId, issueId), eq(issueSubscriptions.userId, userId)));
  return row?.subscribed ?? false;
}

/** The issue page's Subscribe / Unsubscribe, for oneself. */
export async function setSubscribed(ref: string, subscribed: boolean, who: PersonScope) {
  const issueId = await resolveIssueRef(ref, who);
  await db
    .insert(issueSubscriptions)
    .values({ issueId, userId: who.userId, subscribed, since: new Date() })
    // Subscribing again keeps the old start, so an unsubscribe by mistake loses nothing.
    .onConflictDoUpdate({
      target: [issueSubscriptions.issueId, issueSubscriptions.userId],
      set: { subscribed },
    });
}
