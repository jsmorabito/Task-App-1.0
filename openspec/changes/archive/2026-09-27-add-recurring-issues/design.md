# Design

## Context

See proposal.md - Why. Relevant existing pieces: `services/issues.ts#createIssue(input, source)` (the single
entry point for making a real issue, already takes a `source` string that lands verbatim in `issue_history`);
`issues.dueDate` is a plain `YYYY-MM-DD` local-calendar string, never a timestamp (`apps/web/src/lib/dates.ts`
has the existing web-side date-math helpers built around this; the server has no equivalent yet); and there is
no scheduling primitive anywhere in the server today (`connector-runtime.ts` only reacts to Postgres
LISTEN/NOTIFY, it doesn't poll on a timer).

## Goals / Non-Goals

**Goals:**

- A `recurring_issues` template row that fully determines what gets stamped onto each spawned issue.
- A boot-time timer, not a new process or dependency, that reliably spawns due issues even after the server
  was offline across one or more missed intervals (catching up by exactly one occurrence, per the spec).
- Reuse `createIssue()` as-is so spawned issues get identifiers, `issue_history`, and NOTIFY for free.

**Non-Goals:**

- Precise wall-clock scheduling (e.g. "at 9:00 AM"). Recurrence is calendar-date granularity, matching how
  `issues.dueDate` already works — same as the Linear screenshots, which only show a date, not a time.
- Complex recurrence rules (weekdays only, "last Friday of the month", skip holidays). Only fixed
  `count` × `unit` intervals.
- Multi-instance/horizontal scaling correctness (e.g. advisory locks against two server processes racing to
  spawn the same template). This app runs as one process on the owner's Mac; not worth the complexity now.

## Decisions

### `recurring_issues` is a standalone table, not a flag on `issues`

Same reasoning as `project_milestones`/`cycles`: a template is a different kind of thing from an issue (it's
never shown in issue lists, has no state/workflow, isn't due itself). Columns:

- `id`, `teamId` (FK, cascade — same as `issues.teamId`)
- Stamped fields: `title`, `description` (nullable), `priority` (nullable, same 0-4 domain), `projectId`
  (nullable, `set null`), `milestoneId` (nullable, `set null`), label list via a join table
  (`recurringIssueLabels`, mirroring `issueLabels`) rather than an array column, for consistency with how
  `issues` already does labels
- Schedule: `intervalCount` (int, `> 0` enforced in the service layer like `priority`'s 0-4 range already is),
  `intervalUnit` (new pg enum `recurrence_unit`: `day` | `week` | `month` | `year`), `nextRunAt` (date, same
  type as `issues.dueDate`), `active` (boolean, default true)
- `createdAt`, `updatedAt`

No `dueTime` — recurrence is date-only (Non-Goals).

### Milestone/project consistency is enforced the same way as issue creation

`createRecurringIssue`/`updateRecurringIssue` call the same `projectForMilestone` check `createIssueTx` uses,
so a template can never hold a milestone outside its project — one rule, one place conceptually, even though
it's a second call site (templates aren't issues, so they can't share the transaction).

### Spawning logic lives in `services/recurring-issues.ts`, triggered by a plain `setInterval`

`runDueRecurringIssues()`:

1. Selects active templates where `nextRunAt <= today` (server's local calendar day, via a small new
   `apps/server/src/lib/dates.ts` ported from the web version's `todayISO`/`addDays`, plus `addWeeks`/
   `addMonths`/`addYears` using native `Date` month/year rollover).
2. For each, in one transaction: calls `createIssue({ ...templateFields, dueDate: nextRunAt }, 'recurring')`,
   then advances `nextRunAt` by exactly one interval from its _previous_ value (not from today) and writes
   it back.
3. If the advanced `nextRunAt` is still `<= today` (a long outage), it is **not** looped again in the same
   pass — the requirement is "catch up by one occurrence", so the next scheduled check will spawn the
   following occurrence, not a burst.

The timer itself (`services/recurring-runtime.ts`, `startRecurringRuntime()`) is a `setInterval` (every 5
minutes — frequent enough that a date rollover is noticed same-day, cheap enough to be a non-issue for a
single-user app) started from `main.ts` next to `startConnectors()`, plus one immediate run at boot so a
missed spawn during downtime resolves as soon as the server comes back up, not up to 5 minutes later.
`stopRecurringRuntime()` clears the interval on SIGINT/SIGTERM alongside `stopConnectors()`.

**Alternative considered**: pg-boss. Rejected for this change — it's the right tool for arbitrary job
scheduling (and is already earmarked for connector `pull()`), but pulling it in here means standing up its
schema, a worker loop, and a new dependency just to check "is any date `<= today`" every few minutes. A timer
is simpler and this isn't blocking future adoption of pg-boss elsewhere.

**Alternative considered**: compute `nextRunAt` as `today + interval` when it's due, instead of `previous +
interval`. Rejected — it silently reschedules recurring dates onto whatever day the server happened to check
them (e.g. a "1st of the month" template drifts if the server was down on the 1st), whereas advancing from
the previous value keeps the cadence anchored to the original `firstDue` date.

### Web: a toggle in `CreateIssueDialog`, not a second dialog

Matches the proposal's UI direction. `CreateIssueDialog` gets one more piece of local state,
`recurring: { intervalCount, intervalUnit } | null`. When non-null: the normal due-date field is replaced by
"First due" + interval controls, and `submit()` calls `recurringIssue.create` instead of `issue.create`. This
avoids forking the dialog's field layout (priority/project/labels/etc. stay identical either way) into a
separate component. `CreateIssueSheet` (phone) gets the same toggle as one more chip.

### Web: templates are managed from Settings, not their own route

A "Recurring" `SettingsSection` (existing pattern — Settings is already a flat list of sections) lists
`recurringIssue.list`, each row: title, team badge, "every N unit", next run date, an active `Switch`, delete.
No dedicated create/edit page — editing the interval or stamped fields happens inline (interval: two small
controls, like the create form) rather than reopening `CreateIssueDialog`, since templates have no detail page
to navigate to and this app has no view of "issues that don't exist yet" to hang a richer editor off of.

## Risks / Trade-offs

- **[Risk]** A `setInterval` timer is invisible in `services/connector-runtime.ts`'s `ctx.setStatus()` pattern
  — there's no Settings visibility into "is the recurring runtime alive". → **Mitigation**: none needed yet;
  each template's own `nextRunAt` in the Recurring settings list is the observable signal that it's working
  (it moves forward after a spawn). Revisit if this ever needs its own health surface.
- **[Risk]** Editing a template's `intervalUnit`/`intervalCount` after creation doesn't retroactively fix an
  already-computed `nextRunAt` drift. → **Mitigation**: out of scope; `updateRecurringIssue` simply leaves
  `nextRunAt` untouched when only the stamped fields or interval change, so the next spawn still uses the old
  schedule until it fires once, then the new interval applies going forward. Acceptable for a low-stakes,
  single-user feature.
- **[Trade-off]** No MCP tool in this change, so Claude can't create/list templates over MCP yet, only the
  owner via the web UI. Consistent with the milestones precedent of not giving every secondary entity MCP
  parity up front; straightforward to add later by wrapping the same service functions.

## Migration Plan

Additive only: new table + new enum via `pnpm db:generate` / applied automatically on next boot
(`runMigrations()`). No existing table or behavior changes, so no rollback complexity beyond the standard
"drop the migration if unused" case common to every other additive change in this repo.
