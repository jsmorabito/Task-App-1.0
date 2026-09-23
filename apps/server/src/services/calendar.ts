import { createHash, timingSafeEqual } from 'node:crypto';
import { and, asc, eq, isNotNull, notInArray } from 'drizzle-orm';
import { db, schema } from '../db';
import { authEnabled, env } from '../env';
import { renderCalendar, type CalendarEntry } from './ical';

const { issues, teams, workflowStates } = schema;

export const CALENDAR_PATH = '/calendar.ics';

/**
 * Who may read the feed. Calendar apps can't send a header or a cookie, so the credential is a
 * `?token=` in the URL — its own token, so a leaked calendar URL can't write issues or open /mcp.
 * Unset: open like the rest of a login-less local setup, but off once sign-in is enabled (which
 * production requires), so it can never be the one unauthenticated way to read tasks.
 */
export const calendarFeedEnabled = () => Boolean(env.CALENDAR_TOKEN) || !authEnabled;

const digest = (s: string) => createHash('sha256').update(s).digest();

export function checkCalendarToken(given: string | undefined): boolean {
  if (!env.CALENDAR_TOKEN) return !authEnabled;
  // Hash both sides so the comparison is constant-time whatever the lengths.
  return timingSafeEqual(digest(given ?? ''), digest(env.CALENDAR_TOKEN));
}

/** The feed's path and query, for Settings to turn into a subscribable URL. */
export function calendarFeed() {
  if (!calendarFeedEnabled()) return { enabled: false as const, path: null };
  const query = env.CALENDAR_TOKEN ? `?token=${encodeURIComponent(env.CALENDAR_TOKEN)}` : '';
  return { enabled: true as const, path: `${CALENDAR_PATH}${query}` };
}

/** Open issues with a due date, as calendar entries (completed and canceled ones drop off). */
export async function listCalendarEntries(): Promise<CalendarEntry[]> {
  const rows = await db
    .select({
      id: issues.id,
      teamKey: teams.key,
      number: issues.number,
      title: issues.title,
      description: issues.description,
      dueDate: issues.dueDate,
      updatedAt: issues.updatedAt,
    })
    .from(issues)
    .innerJoin(teams, eq(teams.id, issues.teamId))
    .innerJoin(workflowStates, eq(workflowStates.id, issues.stateId))
    .where(
      and(isNotNull(issues.dueDate), notInArray(workflowStates.type, ['completed', 'canceled'])),
    )
    .orderBy(asc(issues.dueDate), asc(teams.key), asc(issues.number));

  return rows.map(({ teamKey, number, dueDate, ...rest }) => ({
    ...rest,
    identifier: `${teamKey}-${number}`,
    dueDate: dueDate!,
  }));
}

export async function renderCalendarFeed(baseUrl: string, now = new Date()) {
  return renderCalendar(await listCalendarEntries(), { name: 'Task App', baseUrl, now });
}
