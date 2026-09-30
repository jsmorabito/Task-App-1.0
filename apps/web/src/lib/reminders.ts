// "Remind me" times, all in the local calendar. Pure (every function takes `now`), so it is tested
// in `reminders.test.ts`. The day-granular choices land at 9:00 AM, like Linear's.

const MORNING = 9;

const at = (day: Date, hours: number, minutes = 0) =>
  new Date(day.getFullYear(), day.getMonth(), day.getDate(), hours, minutes);

const plusDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/** Same day of month `n` months on, clamped (Jan 31 + 1 month = Feb 28/29, not Mar 3). */
function plusMonths(d: Date, n: number) {
  const target = new Date(d.getFullYear(), d.getMonth() + n, 1);
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  return new Date(target.getFullYear(), target.getMonth(), Math.min(d.getDate(), last));
}

/** The next `weekday` (0 = Sunday) strictly after `d`'s day. */
const nextWeekday = (d: Date, weekday: number) => plusDays(d, ((weekday - d.getDay() + 6) % 7) + 1);

export type ReminderPreset = { label: string; at: Date };

/** The menu's fixed choices, as in Linear. */
export function reminderPresets(now: Date): ReminderPreset[] {
  const hour = new Date(now.getTime() + 3_600_000);
  hour.setSeconds(0, 0);
  return [
    { label: 'An hour from now', at: hour },
    { label: 'Tomorrow', at: at(plusDays(now, 1), MORNING) },
    { label: 'Next week', at: at(nextWeekday(now, 1), MORNING) },
    { label: 'A month from now', at: at(plusMonths(now, 1), MORNING) },
  ];
}

// prettier-ignore
const UNITS: Record<string, 'minute' | 'hour' | 'day' | 'week' | 'month' | 'year'> = {
  m: 'minute', min: 'minute', mins: 'minute', minute: 'minute', minutes: 'minute',
  h: 'hour', hr: 'hour', hrs: 'hour', hour: 'hour', hours: 'hour',
  d: 'day', day: 'day', days: 'day',
  w: 'week', wk: 'week', wks: 'week', week: 'week', weeks: 'week',
  mo: 'month', mon: 'month', month: 'month', months: 'month',
  y: 'year', yr: 'year', yrs: 'year', year: 'year', years: 'year',
};

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

const WEEKDAY_WORDS = [
  ['sun', 'sunday'],
  ['mon', 'monday'],
  ['tue', 'tues', 'tuesday'],
  ['wed', 'weds', 'wednesday'],
  ['thu', 'thur', 'thurs', 'thursday'],
  ['fri', 'friday'],
  ['sat', 'saturday'],
].flat();

const isWeekdayWord = (word: string) => WEEKDAY_WORDS.includes(word);

const weekdayIndex = (word: string) =>
  isWeekdayWord(word) ? WEEKDAYS.findIndex((w) => word.startsWith(w)) : -1;

const monthIndex = (word: string) =>
  word.length >= 3 ? MONTHS.findIndex((m) => word.startsWith(m)) : -1;

/**
 * `4pm`, `4 pm`, `4:30pm`, `16:00`, `noon`, `midnight` → [hours, minutes]. With `bareHour`, also a
 * plain hour ("friday at 4"): 1–6 mean the afternoon, as people mean them; 7–12 and 13–23 are
 * taken as written.
 */
function parseTime(text: string, { bareHour = false } = {}): [number, number] | null {
  if (text === 'noon') return [12, 0];
  if (text === 'midnight') return [0, 0];
  const m = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm|a|p)?$/.exec(text);
  if (!m) return null;
  let hours = Number(m[1]);
  const minutes = Number(m[2] ?? 0);
  const meridiem = m[3]?.[0];
  if (minutes > 59) return null;
  // Typed alone, a bare number ("4") is too ambiguous to be a time; after a day it isn't.
  if (!meridiem && m[2] === undefined) {
    if (!bareHour || hours > 23) return null;
    return [hours >= 1 && hours <= 6 ? hours + 12 : hours, 0];
  }
  if (meridiem) {
    if (hours < 1 || hours > 12) return null;
    hours = (hours % 12) + (meridiem === 'p' ? 12 : 0);
  } else if (hours > 23) return null;
  return [hours, minutes];
}

/** Splits "tomorrow at 4pm" / "friday 10:30" into a day part and an optional time. */
function splitTime(text: string): { day: string; time: [number, number] | null } {
  const m = /^(.*?)(?:\s+(?:at\s+)?)(\d{1,2}(?::\d{2})?\s*(?:am|pm|a|p)?|noon|midnight)$/.exec(
    text,
  );
  if (m) {
    const time = parseTime(m[2]!, { bareHour: true });
    if (time) return { day: m[1]!, time };
  }
  return { day: text, time: null };
}

/**
 * Reads what the owner typed in the menu's field: "4 pm", "2 days", "in 5 weeks", "3h",
 * "tomorrow", "tomorrow 4pm", "friday", "next monday at 10", "oct 5", "5 october 2pm",
 * "next week", "next month". Only future times; `null` when it can't tell.
 */
export function parseReminder(input: string, now: Date): Date | null {
  const text = input.trim().toLowerCase().replace(/\s+/g, ' ').replace(/[.,]$/, '');
  if (!text) return null;
  const result = parse(text, now);
  return result && result.getTime() > now.getTime() ? result : null;
}

function parse(text: string, now: Date): Date | null {
  // "in 5 weeks", "2 days", "3h", "an hour", "a week"
  const rel = /^(?:in\s+)?(\d+|an?)\s*([a-z]+)(?:\s+from now)?$/.exec(text);
  if (rel && UNITS[rel[2]!]) {
    const n = /^\d+$/.test(rel[1]!) ? Number(rel[1]) : 1;
    const unit = UNITS[rel[2]!]!;
    if (unit === 'minute' || unit === 'hour') {
      const d = new Date(now.getTime() + n * (unit === 'minute' ? 60_000 : 3_600_000));
      d.setSeconds(0, 0);
      return d;
    }
    const day =
      unit === 'day'
        ? plusDays(now, n)
        : unit === 'week'
          ? plusDays(now, 7 * n)
          : plusMonths(now, unit === 'month' ? n : 12 * n);
    return at(day, MORNING);
  }

  // A time alone: today if it's still ahead, else tomorrow.
  const time = parseTime(text);
  if (time) {
    const today = at(now, ...time);
    return today > now ? today : at(plusDays(now, 1), ...time);
  }

  // "oct 5" splits as "oct" at 5; when the day part doesn't parse, the whole text is the day.
  const split = splitTime(text);
  const withTime = split.time && parseDay(split.day, now);
  if (withTime) return at(withTime, ...split.time!);
  const day = parseDay(text, now);
  return day ? at(day, MORNING) : null;
}

function parseDay(text: string, now: Date): Date | null {
  if (text === 'today' || text === 'tonight') return now;
  if (text === 'tomorrow' || text === 'tmrw' || text === 'tmr') return plusDays(now, 1);
  if (text === 'next week') return nextWeekday(now, 1);
  if (text === 'next month') return plusMonths(now, 1);

  // "friday", "next friday", "on fri"
  const wd = /^(?:next\s+|on\s+)?([a-z]+)$/.exec(text);
  if (wd) {
    const i = weekdayIndex(wd[1]!);
    if (i >= 0) return nextWeekday(now, i);
  }

  // "oct 5", "october 5th", "5 oct", "5th of october"
  const md =
    /^([a-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?$/.exec(text) ??
    /^(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([a-z]+)$/.exec(text);
  if (md) {
    const [word, num] = /^\d/.test(md[1]!) ? [md[2]!, md[1]!] : [md[1]!, md[2]!];
    const month = monthIndex(word);
    const date = Number(num);
    if (month < 0 || date < 1 || date > 31) return null;
    let d = new Date(now.getFullYear(), month, date);
    if (d.getMonth() !== month) return null; // "feb 30"
    if (at(d, 23, 59) < now) d = new Date(now.getFullYear() + 1, month, date);
    return d;
  }
  return null;
}

const DATE_TIME = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
});

const FULL = new Intl.DateTimeFormat(undefined, { dateStyle: 'full', timeStyle: 'short' });

/** "Wed, 30 Sep, 1:14 PM" (in the locale's order). */
export const formatReminder = (d: Date) => DATE_TIME.format(d);

/** "Thursday, October 1, 2026 at 9:00 AM", for tooltips. */
export const formatReminderFull = (d: Date) => FULL.format(d);

/** "21 hours from now", "3 days from now", "in a minute" — the header chip. */
export function reminderFromNow(d: Date, now: Date): string {
  const minutes = Math.round((d.getTime() - now.getTime()) / 60_000);
  const hours = Math.round(minutes / 60);
  const days = Math.round(minutes / 1440);
  // The unit is picked from the exact span, so 23h40m reads "24 hours", not "1 day".
  const [n, unit] =
    minutes < 60
      ? [minutes, 'minute']
      : minutes < 1440
        ? [hours, 'hour']
        : minutes < 7 * 1440
          ? [days, 'day']
          : minutes < 30 * 1440
            ? [Math.round(days / 7), 'week']
            : [Math.round(days / 30), 'month'];
  if (n < 1) return 'in a minute';
  return `${n} ${unit}${n === 1 ? '' : 's'} from now`;
}
