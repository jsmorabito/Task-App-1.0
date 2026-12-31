import { sql } from 'drizzle-orm';
import { db, schema } from '../db';
import { withPeople } from './people';
import { getIssuesByIds, resolveIssueRef } from './issues';
import type { Scope } from './scope';
import { OWN_SOURCES } from './sources';

const { inboxState } = schema;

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

/**
 * Linear-style inbox: one row per issue that something other than the owner created, changed or
 * commented on, or whose reminder came due, showing the latest such event. Derived from `issue_history` + `comments`; the only
 * state of its own is `inbox_state` (read / archived marks). Archiving hides the issue until the
 * next event after it; reading marks everything up to now as seen.
 */
export async function listInbox(scope: Scope) {
  const own = sql.join(
    OWN_SOURCES.map((s) => sql`${s}`),
    sql`, `,
  );
  const { rows } = await db.execute<ActivityRow>(sql`
    with activity as (
      select issue_id, 'history' as kind, field, "from", "to", null::text as body, source, user_id, created_at
        from issue_history where source not in (${own})
      union all
      select issue_id, 'comment', null, null, null, body, source, user_id, created_at
        from comments where source not in (${own})
      union all
      -- A reminder is news at its time whoever set it (usually the owner); see services/reminders.ts.
      select issue_id, 'reminder', null, null, null, null, source, null::uuid, remind_at
        from issue_reminders where remind_at <= now()
    ),
    visible as (
      select a.*, s.read_at
        from activity a
        join issues i on i.id = a.issue_id and i.deleted_at is null
                      and i.workspace_id = ${scope.workspaceId}
        left join inbox_state s on s.issue_id = a.issue_id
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
    scope,
  );
  const issuesById = new Map(
    (
      await getIssuesByIds(
        latest.map((r) => r.issue_id),
        scope,
      )
    ).map((i) => [i.id, i]),
  );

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
          source: r.source,
          by: r.by,
          createdAt: r.created_at,
        },
      },
    ];
  });
}

/** For the badge on the Inbox tab. */
export async function inboxUnreadCount(scope: Scope) {
  return (await listInbox(scope)).filter((item) => item.unread).length;
}

async function setMarks(
  refs: string[],
  marks: { readAt?: Date | null; archivedAt?: Date | null },
  scope: Scope,
) {
  const ids = await Promise.all(refs.map((ref) => resolveIssueRef(ref, scope)));
  if (!ids.length) return;
  await db
    .insert(inboxState)
    .values(ids.map((issueId) => ({ issueId, ...marks })))
    .onConflictDoUpdate({
      target: inboxState.issueId,
      set: {
        ...('readAt' in marks && { readAt: sql`excluded.read_at` }),
        ...('archivedAt' in marks && { archivedAt: sql`excluded.archived_at` }),
      },
    });
}

export const markInboxRead = (refs: string[], scope: Scope) =>
  setMarks(refs, { readAt: new Date() }, scope);

export const markInboxUnread = (refs: string[], scope: Scope) =>
  setMarks(refs, { readAt: null }, scope);

/** Out of the inbox (and read) until something new happens to the issue. */
export const archiveInbox = (refs: string[], scope: Scope) => {
  const now = new Date();
  return setMarks(refs, { readAt: now, archivedAt: now }, scope);
};

/** Undo of an archive: back in the inbox, with its old events. */
export const unarchiveInbox = (refs: string[], scope: Scope) =>
  setMarks(refs, { archivedAt: null }, scope);

export async function markAllInboxRead(scope: Scope) {
  const items = await listInbox(scope);
  await markInboxRead(
    items.filter((i) => i.unread).map((i) => i.issue.id),
    scope,
  );
}

export async function archiveAllInbox({ readOnly }: { readOnly: boolean }, scope: Scope) {
  const items = await listInbox(scope);
  await archiveInbox(
    items.filter((i) => !readOnly || !i.unread).map((i) => i.issue.id),
    scope,
  );
}
