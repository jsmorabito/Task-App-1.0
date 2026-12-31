import { runDueRecurringIssuesEverywhere } from './recurring-issues';

// A date rollover is noticed same-day; cheap enough that more frequent checks aren't worth it for a
// single-user app. No job queue (pg-boss is future work scoped to connector pull(), per CLAUDE.md) —
// this is just "is any date <= today", which a plain timer answers fine.
const INTERVAL_MS = 5 * 60_000;

let timer: ReturnType<typeof setInterval> | undefined;

function run() {
  runDueRecurringIssuesEverywhere().catch((err) =>
    console.error('runDueRecurringIssues failed', err),
  );
}

/** Runs once immediately (so downtime resolves as soon as the server is back up, not up to
 * `INTERVAL_MS` later), then on a timer. */
export function startRecurringRuntime() {
  run();
  timer = setInterval(run, INTERVAL_MS);
}

export function stopRecurringRuntime() {
  clearInterval(timer);
  timer = undefined;
}
