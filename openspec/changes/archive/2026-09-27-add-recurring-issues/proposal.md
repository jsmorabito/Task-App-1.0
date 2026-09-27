# Proposal

## Why

Recurring chores (weekly trash day, monthly bill review, daily standup notes) currently have to be
re-created by hand every time they come due. Linear solves this with a "Make recurring…" flow on issue
creation that spawns a fresh issue on a schedule. This change brings the same capability to Task App.

## What Changes

- `CreateIssueDialog` (and its phone counterpart) gain a "Repeat" toggle. Turning it on hides the normal
  due-date field and reveals "First due" + "repeats every N day/week/month/year", and the submit button
  changes from "Create issue" to "Create recurring issue".
- A new `recurringIssues` table stores the recurrence template: the issue fields to stamp onto each spawn
  (team, title, description, priority, project, labels), the interval (`count` + `unit`), and scheduling
  state (`nextRunAt`, `active`).
- A new service module (`services/recurring-issues.ts`) owns CRUD for templates and `runDueRecurringIssues()`,
  which finds templates whose `nextRunAt` has passed, spawns one issue per template via the existing
  `createIssue()` service function (`source: 'recurring'`), and advances `nextRunAt` by the interval — once
  per pass, so a long server outage produces exactly one catch-up issue per template, not a backlog.
- A lightweight in-process interval timer, started from `main.ts` alongside the other boot steps, calls
  `runDueRecurringIssues()` periodically. No new job-queue dependency (pg-boss remains future work scoped
  to connector `pull()`, per CLAUDE.md).
- A new tRPC router (`recurringIssue`: `list`, `create`, `update` for pause/resume/interval edits, `delete`)
  exposes template management to the web UI.
- A new "Recurring" section on the Settings page lists templates (title, team, interval, next run, active
  toggle) with pause/resume and delete actions.
- `issue_history`'s existing free-text `source` column accepts a new value, `'recurring'`, for the `created`
  row on spawned issues — no schema change needed there, `history-diff.ts`/`recordCreated` already treat
  `source` as an opaque string.

## Capabilities

### New Capabilities

- `recurring-issues`: creating, listing, pausing/resuming, editing the interval of, and deleting recurring
  issue templates; and the scheduled spawning of real issues from active templates.

### Modified Capabilities

(none — no existing spec's requirements change; issue creation itself has no spec today, and this change
only adds a new template entity and a new source value, it doesn't alter how `issues.create` behaves)

## Impact

- **Schema**: new `recurring_issues` table (Drizzle migration via `pnpm db:generate`); no changes to `issues`.
- **Front doors affected**: web UI (`CreateIssueDialog`/`CreateIssueSheet`, new Settings section) and a new
  tRPC router. MCP: no new tool in this change (matches the milestones precedent of not giving every
  secondary entity MCP parity up front) — can be added later if useful. Connectors: unaffected.
- **New runtime behavior**: an in-process periodic timer in the server process (`apps/server/src/main.ts`
  or a new `services/recurring-runtime.ts`), analogous in spirit to `connector-runtime.ts` but simpler
  (no LISTEN/NOTIFY needed — recurring issues aren't driven by external events).
