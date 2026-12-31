import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { and, asc, eq, isNotNull, isNull, notInArray } from 'drizzle-orm';
import { db, schema } from '../db';
import { env } from '../env';
import { FIRST_WORKSPACE, type Scope } from './scope';
import { inWorkspace } from './scoped';
import { renderCalendar, type CalendarEntry } from './ical';
import { serverOwnerWorkspace } from './users';

const { issues, teams, workflowStates, workspaces } = schema;

export const CALENDAR_PATH = '/calendar.ics';

/**
 * The feed's `?token=`. Calendar apps can't send a header or a cookie, so the credential rides in
 * the URL — and it isn't API_TOKEN, so a leaked calendar URL can't write issues or open /mcp.
 * CALENDAR_TOKEN when set (change it to revoke subscriptions); otherwise derived from
 * SESSION_SECRET, so the feed works with no extra setting wherever sign-in is on. Neither: sign-in
 * is off too (env.ts requires SESSION_SECRET with it), and the feed is as open as the app.
 *
 * That is the first workspace's token, unchanged since it was the only one. Every other workspace has
 * its own, derived from its id, so no feed's URL opens another's.
 */
function calendarToken({ workspaceId }: Scope) {
  const isFirst = workspaceId === FIRST_WORKSPACE.workspaceId;
  if (isFirst && env.CALENDAR_TOKEN) return env.CALENDAR_TOKEN;
  const secret = env.SESSION_SECRET ?? env.CALENDAR_TOKEN;
  return (
    secret &&
    createHmac('sha256', secret)
      .update(isFirst ? 'calendar-feed' : `calendar-feed:${workspaceId}`)
      .digest('base64url')
  );
}

const digest = (s: string) => createHash('sha256').update(s).digest();

function checkCalendarToken(given: string | undefined, scope: Scope): boolean {
  const token = calendarToken(scope);
  if (!token) return true;
  // Hash both sides so the comparison is constant-time whatever the lengths.
  return timingSafeEqual(digest(given ?? ''), digest(token));
}

/**
 * The workspace whose feed a URL opens, or null when it opens none: an unknown workspace, one the server
 * owner (who the feeds are for) is no longer in, or a token that isn't that workspace's.
 */
export async function openCalendar(slug: string | undefined, token: string | undefined) {
  const workspace = await serverOwnerWorkspace(slug === undefined ? FIRST_WORKSPACE : { slug });
  return workspace && checkCalendarToken(token, workspace) ? workspace : null;
}

/** The feed's path and query, for Settings to turn into a subscribable URL. */
export async function calendarFeed({ workspaceId }: Scope) {
  const query = new URLSearchParams();
  // The first workspace's address stays the one people subscribed to before there were several.
  if (workspaceId !== FIRST_WORKSPACE.workspaceId) {
    const [workspace] = await db
      .select({ slug: workspaces.slug })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId));
    query.set('workspace', workspace!.slug);
  }
  const token = calendarToken({ workspaceId });
  if (token) query.set('token', token);
  return { path: `${CALENDAR_PATH}${query.size ? `?${query}` : ''}` };
}

/** Open issues with a due date, as calendar entries (completed and canceled ones drop off). */
export async function listCalendarEntries(scope: Scope): Promise<CalendarEntry[]> {
  const rows = await db
    .select({
      id: issues.id,
      teamKey: teams.key,
      number: issues.number,
      title: issues.title,
      description: issues.description,
      dueDate: issues.dueDate,
      dueTime: issues.dueTime,
      updatedAt: issues.updatedAt,
    })
    .from(issues)
    .innerJoin(teams, eq(teams.id, issues.teamId))
    .innerJoin(workflowStates, eq(workflowStates.id, issues.stateId))
    .where(
      and(
        inWorkspace(issues, scope),
        isNotNull(issues.dueDate),
        isNull(issues.deletedAt),
        notInArray(workflowStates.type, ['triage', 'completed', 'canceled']),
      ),
    )
    .orderBy(asc(issues.dueDate), asc(teams.key), asc(issues.number));

  return rows.map(({ teamKey, number, dueDate, ...rest }) => ({
    ...rest,
    identifier: `${teamKey}-${number}`,
    dueDate: dueDate!,
  }));
}

export async function renderCalendarFeed(
  origin: string,
  workspace: Scope & { slug: string; name: string },
  now = new Date(),
) {
  const isFirst = workspace.workspaceId === FIRST_WORKSPACE.workspaceId;
  return renderCalendar(await listCalendarEntries(workspace), {
    // Told apart in the calendar app's list; the first keeps the name it was subscribed under.
    name: isFirst ? 'Task App' : `Task App: ${workspace.name}`,
    baseUrl: `${origin}/w/${workspace.slug}`,
    now,
  });
}
