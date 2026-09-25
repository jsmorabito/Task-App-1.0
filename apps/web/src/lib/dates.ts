// Issue due dates are plain `YYYY-MM-DD` strings (no time, no zone). Everything here works in the
// *local* calendar — never `toISOString()`, which is UTC and puts evening tasks on tomorrow.

const pad = (n: number) => String(n).padStart(2, '0');

export function toISODate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function fromISODate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y!, m! - 1, d!);
}

export function addDays(iso: string, days: number): string {
  const d = fromISODate(iso);
  d.setDate(d.getDate() + days);
  return toISODate(d);
}

export const todayISO = () => toISODate(new Date());

const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
const monthDay = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

export const formatWeekday = (iso: string) => weekday.format(fromISODate(iso));
export const formatMonthDay = (iso: string) => monthDay.format(fromISODate(iso));

/** `'14:30'` → `'2:30 PM'` (or the locale's own time format). */
export function formatTime(hm: string): string {
  const [h, m] = hm.split(':').map(Number) as [number, number];
  return time.format(new Date(2000, 0, 1, h, m));
}

export function isWeekend(iso: string): boolean {
  const day = fromISODate(iso).getDay();
  return day === 0 || day === 6;
}

/**
 * Where a target date stands relative to today, for the project update composer: "Due today",
 * "Due in 3 days", "2 days overdue". `null` for no date. Whole local calendar days (DST-safe).
 */
export function dueState(iso: string | null | undefined, today = todayISO()) {
  if (!iso) return null;
  const [a, b] = [fromISODate(today), fromISODate(iso)];
  const days = Math.round(
    (Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) -
      Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) /
      86_400_000,
  );
  const n = Math.abs(days);
  const label =
    days === 0
      ? 'Due today'
      : days > 0
        ? `Due in ${n} ${n === 1 ? 'day' : 'days'}`
        : `${n} ${n === 1 ? 'day' : 'days'} overdue`;
  return { days, label, overdue: days < 0 };
}
