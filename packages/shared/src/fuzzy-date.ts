// Fuzzy dates (Linear's start/target dates): a calendar period at one of five resolutions, written as
// one token — `2026-10-15`, `2026-11`, `2026-Q4`, `2026-H2`, `2026`. Pure, no clock of its own: callers
// pass `today` as a local-calendar `YYYY-MM-DD`. The database stores an anchor date plus the
// resolution (a start on its period's first day, a target on its last), so SQL can sort and compare
// plain dates; `toToken` / `fuzzyStart` / `fuzzyEnd` convert at the boundary.

export const RESOLUTIONS = ['day', 'month', 'quarter', 'half', 'year'] as const;
export type Resolution = (typeof RESOLUTIONS)[number];

export type FuzzyPeriod = {
  resolution: Resolution;
  /** First day of the period, `YYYY-MM-DD`. */
  start: string;
  /** Last day of the period, `YYYY-MM-DD`. */
  end: string;
};

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** Months `from`..`to` (1-based, inclusive) of year `y` as a period. */
function months(resolution: Resolution, y: number, from: number, to: number): FuzzyPeriod {
  return { resolution, start: iso(y, from, 1), end: iso(y, to, daysIn(y, to)) };
}

const TOKEN = /^(\d{4})(?:-(?:(\d{2})(?:-(\d{2}))?|Q([1-4])|H([12])))?$/;

/** The period a token names, or null for anything that isn't a valid token. */
export function parseFuzzy(token: string): FuzzyPeriod | null {
  const m = TOKEN.exec(token);
  if (!m) return null;
  const y = Number(m[1]);
  if (m[4]) {
    const q = Number(m[4]);
    return months('quarter', y, q * 3 - 2, q * 3);
  }
  if (m[5]) {
    const h = Number(m[5]);
    return months('half', y, h * 6 - 5, h * 6);
  }
  if (m[2] === undefined) return months('year', y, 1, 12);
  const mo = Number(m[2]);
  if (mo < 1 || mo > 12) return null;
  if (m[3] === undefined) return months('month', y, mo, mo);
  const d = Number(m[3]);
  if (d < 1 || d > daysIn(y, mo)) return null;
  const day = iso(y, mo, d);
  return { resolution: 'day', start: day, end: day };
}

export const isFuzzyToken = (token: string) => parseFuzzy(token) !== null;

/** The token of the period at `resolution` that contains `date` (`YYYY-MM-DD`). */
export function toToken(date: string, resolution: Resolution): string {
  const y = date.slice(0, 4);
  const mo = Number(date.slice(5, 7));
  switch (resolution) {
    case 'day':
      return date.slice(0, 10);
    case 'month':
      return date.slice(0, 7);
    case 'quarter':
      return `${y}-Q${Math.ceil(mo / 3)}`;
    case 'half':
      return `${y}-H${mo <= 6 ? 1 : 2}`;
    case 'year':
      return y;
  }
}

function must(token: string): FuzzyPeriod {
  const p = parseFuzzy(token);
  if (!p) throw new Error(`Invalid fuzzy date: ${token}`);
  return p;
}

export const fuzzyResolution = (token: string) => must(token).resolution;
/** First day of the token's period — how a start date is stored and compared. */
export const fuzzyStart = (token: string) => must(token).start;
/** Last day of the token's period — how a target date is stored, sorted and compared. */
export const fuzzyEnd = (token: string) => must(token).end;

/** A target is overdue only once its whole period has ended. */
export const isOverdue = (token: string, today: string) => fuzzyEnd(token) < today;

/** Whether the token's period hasn't begun yet (e.g. next quarter, seen from this one). */
export const startsAfter = (token: string, today: string) => fuzzyStart(token) > today;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthName = (month: number) => MONTHS[month - 1]!;

/**
 * The short label: `Oct 15`, `Nov`, `Q4 2026`, `H2 2026`, `2026`. A day or a month adds its year when
 * it isn't the current one; quarters and halves always carry it, like Linear's.
 */
export function formatFuzzy(token: string, today: string): string {
  const p = must(token);
  const y = token.slice(0, 4);
  const year = y === today.slice(0, 4) ? '' : ` ${y}`;
  switch (p.resolution) {
    case 'day':
      return `${monthName(Number(token.slice(5, 7)))} ${Number(token.slice(8, 10))}${year}`;
    case 'month':
      return `${monthName(Number(token.slice(5, 7)))}${year}`;
    case 'quarter':
    case 'half':
      return `${token.slice(5)} ${y}`;
    case 'year':
      return y;
  }
}

/** `Jun 29 → H2 2026`, or the one that is set; '' for neither. */
export function formatRange(
  start: string | null | undefined,
  target: string | null | undefined,
  today: string,
): string {
  const s = start ? formatFuzzy(start, today) : '';
  const t = target ? formatFuzzy(target, today) : '';
  return s && t ? `${s} → ${t}` : s || t;
}

/**
 * A heading for a target period relative to today: "This month", "Next month", "This quarter",
 * "This year", else the period's label.
 */
export function relativeFuzzy(token: string, today: string): string {
  const p = must(token);
  if (p.resolution !== 'day' && token === toToken(today, p.resolution)) {
    return { month: 'This month', quarter: 'This quarter', half: 'This half', year: 'This year' }[
      p.resolution
    ];
  }
  if (p.resolution === 'month') {
    const [y, m] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))];
    const next = m === 12 ? `${y + 1}-01` : `${y}-${pad(m + 1)}`;
    if (token === next) return 'Next month';
  }
  return formatFuzzy(token, today);
}

/** The token one period later (`steps` > 0) or earlier, at the same resolution. */
export function shiftFuzzy(token: string, steps: number): string {
  const p = must(token);
  const y = Number(token.slice(0, 4));
  const mo = Number(p.start.slice(5, 7));
  const span = { day: 0, month: 1, quarter: 3, half: 6, year: 12 }[p.resolution];
  if (p.resolution === 'day') {
    const d = new Date(Date.UTC(y, mo - 1, Number(token.slice(8, 10)) + steps));
    return iso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }
  const total = y * 12 + (mo - 1) + span * steps;
  return toToken(iso(Math.floor(total / 12), (total % 12) + 1, 1), p.resolution);
}

/** Which of two targets ends first (by last day), then the finer period first on a tie
 * (`2026-12` before `2026-Q4`). */
export function compareTargets(a: string, b: string): number {
  const [ea, eb] = [fuzzyEnd(a), fuzzyEnd(b)];
  if (ea !== eb) return ea < eb ? -1 : 1;
  return RESOLUTIONS.indexOf(fuzzyResolution(a)) - RESOLUTIONS.indexOf(fuzzyResolution(b));
}
