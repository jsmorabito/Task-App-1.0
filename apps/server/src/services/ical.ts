// iCalendar (RFC 5545) rendering for the due-date feed. Pure: no database, no clock of its own,
// so it can be unit-tested byte for byte.

export interface CalendarEntry {
  /** Stable across edits, so a calendar app moves the event instead of duplicating it. */
  id: string;
  identifier: string;
  title: string;
  description: string | null;
  /** Local-calendar `YYYY-MM-DD`. */
  dueDate: string;
  updatedAt: Date;
}

export interface CalendarOptions {
  name: string;
  /** Origin the issue links point at, e.g. `https://tasks.example.com`. */
  baseUrl: string;
  now: Date;
}

const CRLF = '\r\n';

/** TEXT values escape backslash, semicolon, comma and newlines (RFC 5545 §3.3.11). */
export const escapeText = (s: string) =>
  s
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');

/**
 * Lines longer than 75 octets are folded: CRLF plus one space (§3.1). Splits on code points so a
 * multi-byte character is never cut in half.
 */
export function foldLine(line: string): string {
  const out: string[] = [];
  let current = '';
  let bytes = 0;
  for (const char of line) {
    const size = Buffer.byteLength(char);
    // The first line holds 75 octets; continuation lines 74 plus the leading space.
    if (bytes + size > (out.length === 0 ? 75 : 74)) {
      out.push(current);
      current = '';
      bytes = 0;
    }
    current += char;
    bytes += size;
  }
  out.push(current);
  return out.join(`${CRLF} `);
}

/** `20260923T071500Z` */
const utcStamp = (d: Date) =>
  d
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');

/** `2026-09-23` → `20260923`; the next day for DTEND (exclusive end of an all-day event). */
const dateValue = (ymd: string) => ymd.replace(/-/g, '');
function nextDay(ymd: string) {
  const [y, m, d] = ymd.split('-').map(Number) as [number, number, number];
  const next = new Date(Date.UTC(y, m - 1, d + 1));
  return next.toISOString().slice(0, 10).replace(/-/g, '');
}

export function renderCalendar(entries: CalendarEntry[], opts: CalendarOptions): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Task App//Due dates//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(opts.name)}`,
    // Hints only: Apple honors them, Google refreshes on its own schedule.
    'REFRESH-INTERVAL;VALUE=DURATION:PT15M',
    'X-PUBLISHED-TTL:PT15M',
  ];

  const stamp = utcStamp(opts.now);
  for (const e of entries) {
    const url = `${opts.baseUrl}/issue/${e.identifier}`;
    const description = e.description?.trim() ? `${e.description.trim()}\n\n${url}` : url;
    lines.push(
      'BEGIN:VEVENT',
      `UID:${e.id}@task-app`,
      `DTSTAMP:${stamp}`,
      `LAST-MODIFIED:${utcStamp(e.updatedAt)}`,
      // All-day and floating: the task is due on that calendar day wherever you are.
      `DTSTART;VALUE=DATE:${dateValue(e.dueDate)}`,
      `DTEND;VALUE=DATE:${nextDay(e.dueDate)}`,
      `SUMMARY:${escapeText(`${e.identifier} ${e.title}`)}`,
      `DESCRIPTION:${escapeText(description)}`,
      `URL:${url}`,
      // A due task doesn't make you busy all day.
      'TRANSP:TRANSPARENT',
      'END:VEVENT',
    );
  }

  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join(CRLF) + CRLF;
}
