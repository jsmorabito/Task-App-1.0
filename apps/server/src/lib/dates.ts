// Calendar dates (`issues.dueDate`, `recurring_issues.nextRunAt`) are plain `YYYY-MM-DD` strings, no
// time, no zone. Everything here works in the server's *local* calendar — never `toISOString()`,
// which is UTC and shifts evening dates to the next day. Ported from apps/web/src/lib/dates.ts,
// which does the same thing for the browser's local calendar.

const pad = (n: number) => String(n).padStart(2, '0');

export function toISODate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function fromISODate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y!, m! - 1, d!);
}

export const todayISO = () => toISODate(new Date());

export function addDays(iso: string, days: number): string {
  const d = fromISODate(iso);
  d.setDate(d.getDate() + days);
  return toISODate(d);
}

export const addWeeks = (iso: string, weeks: number): string => addDays(iso, weeks * 7);

// Native `Date#setMonth`/`setFullYear` overflow semantics: a result day that doesn't exist in the
// target month rolls forward (Jan 31 + 1 month -> Mar 3, since Feb has 28 days).
export function addMonths(iso: string, months: number): string {
  const d = fromISODate(iso);
  d.setMonth(d.getMonth() + months);
  return toISODate(d);
}

export function addYears(iso: string, years: number): string {
  const d = fromISODate(iso);
  d.setFullYear(d.getFullYear() + years);
  return toISODate(d);
}
