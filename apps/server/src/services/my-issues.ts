import {
  and,
  asc,
  desc,
  eq,
  exists,
  inArray,
  isNull,
  notExists,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { unionAll } from 'drizzle-orm/pg-core';
import { db, schema } from '../db';
import { getIssuesByIds, withBlocks } from './issues';
import type { PersonScope } from './scope';
import { inWorkspace, ofPerson } from './scoped';
import { ownerUser } from './users';

const { assignees, comments, issueHistory, issues, issueSubscriptions, workflowStates } = schema;

/** The tabs of the My issues page, Linear's. */
export const MY_ISSUES_VIEWS = ['assigned', 'created', 'subscribed', 'activity'] as const;
export type MyIssuesView = (typeof MY_ISSUES_VIEWS)[number];

const LIMIT = 300;

/**
 * One person's issues, in list shape. Those in triage are included, unlike in the other lists: an issue
 * someone reported is theirs while it waits. Open ones come first, so the limit cuts finished work.
 */
export async function listMyIssues(view: MyIssuesView, who: PersonScope) {
  const ids =
    view === 'activity' ? await activeIds(who) : await idsWhere(await isMine(view, who), who);
  const byId = new Map((await getIssuesByIds(ids, who)).map((issue) => [issue.id, issue]));
  return withBlocks(ids.flatMap((id) => byId.get(id) ?? []));
}

const live = (who: PersonScope) => and(inWorkspace(issues, who), isNull(issues.deletedAt));

async function idsWhere(mine: SQL | undefined, who: PersonScope) {
  const rows = await db
    .select({ id: issues.id })
    .from(issues)
    .innerJoin(workflowStates, eq(workflowStates.id, issues.stateId))
    .where(and(live(who), mine))
    .orderBy(
      asc(sql`${workflowStates.type} in ('completed', 'canceled')`),
      desc(issues.createdAt),
      asc(issues.id),
    )
    .limit(LIMIT);
  return rows.map((row) => row.id);
}

async function isMine(view: Exclude<MyIssuesView, 'activity'>, who: PersonScope) {
  if (view === 'assigned') {
    return inArray(
      issues.assigneeId,
      db.select({ id: assignees.id }).from(assignees).where(ofPerson(assignees, who)),
    );
  }
  if (view === 'subscribed') {
    return exists(
      db
        .select({ one: sql`1` })
        .from(issueSubscriptions)
        .where(
          and(
            eq(issueSubscriptions.issueId, issues.id),
            eq(issueSubscriptions.userId, who.userId),
            eq(issueSubscriptions.subscribed, true),
          ),
        ),
    );
  }
  const created = (by?: SQL) =>
    db
      .select({ one: sql`1` })
      .from(issueHistory)
      .where(and(eq(issueHistory.issueId, issues.id), eq(issueHistory.field, 'created'), by));
  const byMe = exists(created(eq(issueHistory.userId, who.userId)));
  // From before the history was kept: the owner's, as on the issue page (`getIssue`).
  const isOwner = (await ownerUser(who)).id === who.userId;
  return isOwner ? or(byMe, notExists(created())) : byMe;
}

/** What they changed or commented on, themselves or through an agent; the latest first. */
async function activeIds(who: PersonScope) {
  const done = unionAll(
    db
      .select({ issueId: issueHistory.issueId, at: issueHistory.createdAt })
      .from(issueHistory)
      .where(eq(issueHistory.userId, who.userId)),
    db
      .select({ issueId: comments.issueId, at: comments.createdAt })
      .from(comments)
      .where(eq(comments.userId, who.userId)),
  ).as('done');
  const rows = await db
    .select({ id: issues.id })
    .from(done)
    .innerJoin(issues, eq(issues.id, done.issueId))
    .where(live(who))
    .groupBy(issues.id)
    .orderBy(desc(sql`max(${done.at})`), asc(issues.id))
    .limit(LIMIT);
  return rows.map((row) => row.id);
}
