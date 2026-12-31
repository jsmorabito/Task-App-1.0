import { mentionedPeople } from '@task-app/shared/mentions';
import { and, eq, sql } from 'drizzle-orm';
import { db, schema } from '../db';
import { withPeople } from './people';
import { getIssuesByIds, resolveIssueRef } from './issues';
import type { PersonScope } from './scope';
import { ofPerson } from './scoped';
import { DIRECT_SOURCES, OWN_SOURCES } from './sources';

const { assignees, inboxState } = schema;

const LIMIT = 100;

type ActivityRow = {
  issue_id: string;
  kind: 'history' | 'comment' | 'reminder';
  field: string | null;
  from: unknown;
  to: unknown;
  body: string | null;
  source: string;
  user_id: string | null;
  created_at: Date | string;
  unread_count: number | string;
  read_at: Date | string | null;
};

/** What a colleague edits by hand without it being news to the issue's followers. */
const QUIET_FIELDS = ['title', 'description', 'labels'];

const list = (values: readonly string[]) =>
  sql.join(
    values.map((v) => sql`${v}`),
    sql`, `,
  );

/**
 * A person's inbox, Linear-style: one row per issue they follow (services/subscriptions.ts) that something
 * or someone else changed or commented on, or whose reminder of theirs came due, showing the latest such
 * event. Left out are their own direct changes, what recurring issues and triage rules do, and colleagues'
 * edits to `QUIET_FIELDS`; what Claude did for them over MCP is in. Derived from `issue_history` +
 * `comments`; the only state of its own is `inbox_state` (their read / archived marks). Archiving hides
 * the issue until the next event after it; reading marks everything up to now as seen.
 */
export async function listInbox(who: PersonScope) {
  const news = sql`(source not in (${list(OWN_SOURCES)})
    or (source in (${list(DIRECT_SOURCES)}) and user_id <> ${who.userId}))`;
  const { rows } = await db.execute<ActivityRow>(sql`
    with events as (
      select issue_id, 'history' as kind, field, "from", "to", null::text as body, source, user_id, created_at
        from issue_history
       where ${news} and not (field in (${list(QUIET_FIELDS)}) and source in (${list(DIRECT_SOURCES)}))
      union all
      select issue_id, 'comment', null, null, null, body, source, user_id, created_at
        from comments where ${news}
    ),
    activity as (
      select e.*
        from events e
        join issue_subscriptions f on f.issue_id = e.issue_id and f.user_id = ${who.userId}
                                  and f.subscribed and (f.since is null or e.created_at >= f.since)
      union all
      -- A reminder is news at its time, followed or not; see services/reminders.ts.
      select issue_id, 'reminder', null, null, null, null, source, null::uuid, remind_at
        from issue_reminders where remind_at <= now() and user_id = ${who.userId}
    ),
    visible as (
      select a.*, s.read_at
        from activity a
        join issues i on i.id = a.issue_id and i.deleted_at is null
                      and i.workspace_id = ${who.workspaceId}
        left join inbox_state s on s.issue_id = a.issue_id and s.user_id = ${who.userId}
       where s.archived_at is null or a.created_at > s.archived_at
    )
    select distinct on (issue_id) *,
           count(*) filter (where read_at is null or created_at > read_at)
             over (partition by issue_id) as unread_count
      from visible
     order by issue_id, created_at desc
  `);

  const latest = await withPeople(
    db,
    rows
      .map(({ user_id, ...r }) => ({ ...r, userId: user_id, created_at: new Date(r.created_at) }))
      .sort((a, b) => b.created_at.getTime() - a.created_at.getTime())
      .slice(0, LIMIT),
    who,
  );
  const issuesById = new Map(
    (
      await getIssuesByIds(
        latest.map((r) => r.issue_id),
        who,
      )
    ).map((i) => [i.id, i]),
  );

  const [me] = await db
    .select({ id: assignees.id })
    .from(assignees)
    .where(and(ofPerson(assignees, who), eq(assignees.kind, 'person')));

  return latest.flatMap((r) => {
    const issue = issuesById.get(r.issue_id);
    if (!issue) return [];
    const unreadCount = Number(r.unread_count);
    return [
      {
        issue,
        unread: unreadCount > 0,
        unreadCount,
        latest: {
          kind: r.kind,
          field: r.field,
          from: r.from,
          to: r.to,
          body: r.body,
          /** The comment asks for them by name. */
          mentionsMe: !!me && mentionedPeople(r.body ?? '').includes(me.id),
          source: r.source,
          by: r.by,
          createdAt: r.created_at,
        },
      },
    ];
  });
}

/** For the badge on the Inbox tab. */
export async function inboxUnreadCount(who: PersonScope) {
  return (await listInbox(who)).filter((item) => item.unread).length;
}

async function setMarks(
  refs: string[],
  marks: { readAt?: Date | null; archivedAt?: Date | null },
  who: PersonScope,
) {
  const ids = await Promise.all(refs.map((ref) => resolveIssueRef(ref, who)));
  if (!ids.length) return;
  await db
    .insert(inboxState)
    .values(ids.map((issueId) => ({ issueId, userId: who.userId, ...marks })))
    .onConflictDoUpdate({
      target: [inboxState.issueId, inboxState.userId],
      set: {
        ...('readAt' in marks && { readAt: sql`excluded.read_at` }),
        ...('archivedAt' in marks && { archivedAt: sql`excluded.archived_at` }),
      },
    });
}

export const markInboxRead = (refs: string[], who: PersonScope) =>
  setMarks(refs, { readAt: new Date() }, who);

export const markInboxUnread = (refs: string[], who: PersonScope) =>
  setMarks(refs, { readAt: null }, who);

/** Out of the inbox (and read) until something new happens to the issue. */
export const archiveInbox = (refs: string[], who: PersonScope) => {
  const now = new Date();
  return setMarks(refs, { readAt: now, archivedAt: now }, who);
};

/** Undo of an archive: back in the inbox, with its old events. */
export const unarchiveInbox = (refs: string[], who: PersonScope) =>
  setMarks(refs, { archivedAt: null }, who);

export async function markAllInboxRead(who: PersonScope) {
  const items = await listInbox(who);
  await markInboxRead(
    items.filter((i) => i.unread).map((i) => i.issue.id),
    who,
  );
}

export async function archiveAllInbox({ readOnly }: { readOnly: boolean }, who: PersonScope) {
  const items = await listInbox(who);
  await archiveInbox(
    items.filter((i) => !readOnly || !i.unread).map((i) => i.issue.id),
    who,
  );
}
