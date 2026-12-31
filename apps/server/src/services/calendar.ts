import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { and, asc, eq, isNotNull, isNull, notInArray } from 'drizzle-orm';
import { db, schema } from '../db';
import { env } from '../env';
import type { Scope } from './scope';
import { inWorkspace } from './scoped';
import { renderCalendar, type CalendarEntry } from './ical';

const { issues, teams, workflowStates } = schema;

export const CALENDAR_PATH = '/calendar.ics';

/**
 * The feed's `?token=`. Calendar apps can't send a header or a cookie, so the credential rides in
 * the URL — and it isn't API_TOKEN, so a leaked calendar URL can't write issues or open /mcp.
 * CALENDAR_TOKEN when set (change it to revoke subscriptions); otherwise derived from
 * SESSION_SECRET, so the feed works with no extra setting wherever sign-in is on. Neither: sign-in
 * is off too (env.ts requires SESSION_SECRET with it), and the feed is as open as the app.
 */
const calendarToken = () =>
  env.CALENDAR_TOKEN ??
  (env.SESSION_SECRET
    ? createHmac('sha256', env.SESSION_SECRET).update('calendar-feed').digest('base64url')
    : undefined);

const digest = (s: string) => createHash('sha256').update(s).digest();

export function checkCalendarToken(given: string | undefined): boolean {
  const token = calendarToken();
  if (!token) return true;
  // Hash both sides so the comparison is constant-time whatever the lengths.
  return timingSafeEqual(digest(given ?? ''), digest(token));
}

/** The feed's path and query, for Settings to turn into a subscribable URL. */
export function calendarFeed() {
  const token = calendarToken();
  return { path: `${CALENDAR_PATH}${token ? `?token=${encodeURIComponent(token)}` : ''}` };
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

export async function renderCalendarFeed(baseUrl: string, scope: Scope, now = new Date()) {
  return renderCalendar(await listCalendarEntries(scope), { name: 'Task App', baseUrl, now });
}
