import { sql } from 'drizzle-orm';
import { db, schema } from '../db';
import { getIssuesByIds, resolveIssueRef } from './issues';

const { inboxState } = schema;

/**
 * Sources that are the owner acting, so their changes never land in the inbox: the app itself,
 * Obsidian (the owner editing the note, which would otherwise flood it on every autosave), and a
 * recurring template (the owner's own scheduled automation, not an external actor), and the in-app
 * agent chat (the owner asked for those changes while watching). Everything else — Claude over MCP,
 * webhooks, other connectors — is news.
 */
const OWN_SOURCES = ['user', 'obsidian', 'recurring', 'agent-chat'];

const LIMIT = 100;

type ActivityRow = {
  issue_id: string;
  kind: 'history' | 'comment' | 'reminder';
  field: string | null;
  from: unknown;
  to: unknown;
  body: string | null;
  source: string;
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
export async function listInbox() {
  const own = sql.join(
    OWN_SOURCES.map((s) => sql`${s}`),
    sql`, `,
  );
  const { rows } = await db.execute<ActivityRow>(sql`
    with activity as (
      select issue_id, 'history' as kind, field, "from", "to", null::text as body, source, created_at
        from issue_history where source not in (${own})
      union all
      select issue_id, 'comment', null, null, null, body, source, created_at
        from comments where source not in (${own})
      union all
      -- A reminder is news at its time whoever set it (usually the owner); see services/reminders.ts.
      select issue_id, 'reminder', null, null, null, null, source, remind_at
        from issue_reminders where remind_at <= now()
    ),
    visible as (
      select a.*, s.read_at
        from activity a
        join issues i on i.id = a.issue_id and i.deleted_at is null
        left join inbox_state s on s.issue_id = a.issue_id
       where s.archived_at is null or a.created_at > s.archived_at
    )
    select distinct on (issue_id) *,
           count(*) filter (where read_at is null or created_at > read_at)
             over (partition by issue_id) as unread_count
      from visible
     order by issue_id, created_at desc
  `);

  const latest = rows
    .map((r) => ({ ...r, created_at: new Date(r.created_at) }))
    .sort((a, b) => b.created_at.getTime() - a.created_at.getTime())
    .slice(0, LIMIT);
  const issuesById = new Map(
    (await getIssuesByIds(latest.map((r) => r.issue_id))).map((i) => [i.id, i]),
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
          createdAt: r.created_at,
        },
      },
    ];
  });
}

/** For the badge on the Inbox tab. */
export async function inboxUnreadCount() {
  return (await listInbox()).filter((item) => item.unread).length;
}

async function setMarks(refs: string[], marks: { readAt?: Date | null; archivedAt?: Date | null }) {
  const ids = await Promise.all(refs.map(resolveIssueRef));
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

export const markInboxRead = (refs: string[]) => setMarks(refs, { readAt: new Date() });

export const markInboxUnread = (refs: string[]) => setMarks(refs, { readAt: null });

/** Out of the inbox (and read) until something new happens to the issue. */
export const archiveInbox = (refs: string[]) => {
  const now = new Date();
  return setMarks(refs, { readAt: now, archivedAt: now });
};

/** Undo of an archive: back in the inbox, with its old events. */
export const unarchiveInbox = (refs: string[]) => setMarks(refs, { archivedAt: null });

export async function markAllInboxRead() {
  const items = await listInbox();
  await markInboxRead(items.filter((i) => i.unread).map((i) => i.issue.id));
}

export async function archiveAllInbox({ readOnly }: { readOnly: boolean }) {
  const items = await listInbox();
  await archiveInbox(items.filter((i) => !readOnly || !i.unread).map((i) => i.issue.id));
}
