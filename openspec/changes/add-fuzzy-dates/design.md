# Design

## Context

- `projects.target_date`, `initiatives.target_date` and `project_milestones.target_date` are Postgres `date`
  columns, read and written as `YYYY-MM-DD` (`dateString` in `services/schemas.ts`). The web edits them with a
  native `<input type="date">` (desktop) or `DateChip` (phone), and formats them with `formatMonthDay`.
- `issues.due_date` (+ `due_time`) drives the week board, Upcoming, `placeIssues`/`sortOrder`, the calendar
  feed, reminders-adjacent UI, history and Obsidian `due:`. This change does not touch it.
- Several readers sort or compare target dates as strings or dates: `listNextActions()` (`target_date asc nulls
  last`), `InitiativeListPage`'s comparator, `ProjectActivity`'s `dueState(project.targetDate)`.
- Pure helpers are needed by three packages: the server (validation, Next actions, history), the web
  (labels, picker, Upcoming groups) and the Obsidian connector (frontmatter). Today the web only imports
  *types* from `@task-app/server`, and the connectors package cannot import the server (the server depends on it).

## Goals / Non-Goals

**Goals:**
- One definition of a fuzzy date (token grammar, bounds, label, overdue), unit-tested, used everywhere.
- Existing date columns and every existing reader keep working unchanged for day-resolution values.
- No change to anything that reads `issues.due_date`.

**Non-Goals:**
- Changing milestones' target date (it stays day-only and keeps its current UI).
- Time zones: everything stays a local-calendar date, like `dueDate`.

## Decisions

### Store an anchor date plus a resolution, not a text token

Each fuzzy date is two columns: the existing/new `date` column and a `*_resolution` column of a new
`date_resolution` enum (`day`, `month`, `quarter`, `half`, `year`), `NOT NULL DEFAULT 'day'`. A **target** is
anchored on the **last** day of its period, a **start** on the **first** day.

- Every existing sort/compare/overdue reader is automatically right: `ORDER BY target_date` orders by period
  end, `dueState()` counts down to the end of the period, Next actions' list order needs no change.
- Existing rows migrate for free: they are day resolution with the date they already have.
- Alternative: one `text` column holding the token (`2026-Q4`). Simpler to read back, but every sort and
  comparison would need parsing (in SQL too), and the existing `date` columns would need a data migration.
  Rejected.
- Alternative: two dates (period start + end). Redundant with the resolution and allows invalid ranges. Rejected.

The writer always derives the anchor from a parsed token, so the anchor/resolution pair is consistent by
construction. A CHECK is not added (it would need date arithmetic per resolution in SQL); the pure parser is
the single gate.

### The wire format is the token; the API also returns the resolution

Inputs (`targetDate`, `startDate`) are a single string token, validated by a zod refinement that calls the
shared parser. A `YYYY-MM-DD` token is day resolution, so every existing caller (web inputs, MCP clients) keeps
working with the same field names. Reads return the **token** in `targetDate`/`startDate` (for day resolution
that is the same string as today) plus `targetResolution`/`startResolution`. The services convert at the
boundary (`toToken(anchor, resolution, side)` / `fromToken(token, side)`).

- Field names are kept (`targetDate`, not `target`) so MCP tool descriptions and the web change minimally.
- Readers that sort by `targetDate` client-side (`InitiativeListPage`) switch to a shared `fuzzyEnd()` helper,
  since `2026-Q4` doesn't sort as a string against `2026-12-01`.

### A new `@task-app/shared` package holds the pure module

`packages/shared` (`@task-app/shared`, exports `./fuzzy-date`), dependency-free, depended on by server, web and
connectors. It exports: `parseFuzzy(token)` → `{ resolution, start, end } | null`, `toToken`, `fuzzyStart`,
`fuzzyEnd`, `isOverdue(token, today)`, `startsAfter(token, today)`, `formatFuzzy(token, today)` and
`formatRange(start, target, today)`. Tests in `node:test`, run by `pnpm test`.

- Alternative: a subpath export from `@task-app/server`: the connectors package can't depend on the server
  (cycle). Alternative: put it in `@task-app/connectors`: wrong home, and pulling it into the web means its
  heavy deps resolve too. A tiny package is the clean fix and a future home for `lib/teamTree.ts`'s mirror.

### Issue targets reject day resolution in the service

`createIssue`/`updateIssue` reject `day` with a `BadRequestError` (the zod schema accepts the shared token
grammar; the issue schema adds `.refine(notDay)`), so tRPC, MCP and connectors agree. The DB column default is
still `day` for uniformity; it is meaningless while `target_date` is null.

### Start ≤ target is checked in the service against the merged row

`updateProject`/`updateInitiative` compute the resulting start and target (patch over the stored row) and
reject `fuzzyStart(start) > fuzzyEnd(target)`. Doing it in the zod schema alone would miss a patch that
changes only one side.

### History: one `target` field with token snapshots

`history-diff.ts` adds `targetDate` to the snapshot and emits `{ field: 'target', from: token, to: token }`.
Tokens are already display-stable (no ids). `IssueActivity` formats them with `formatFuzzy`. The 5-minute burst
coalescing and "ends where it started" deletion apply unchanged. Projects and initiatives have no field
history, so nothing to add there.

### Next actions: parked is computed in SQL-loaded rows, ordered by the pure comparator

`listNextActions()` already loads open issues of started projects. It also selects `target_date` and
`target_resolution`; in code, an `unstarted` issue whose `fuzzyStart(token) > today` is counted as parked and
excluded before `pickNextAction`. `today` is the server's local date (`todayISO` equivalent), the same notion
the calendar feed uses. The pure `isParked(candidate, today)` lives beside `nextActionOrder` and is unit-tested.

### Upcoming groups are computed client-side from the existing cache

`issue.list({ limit: 500 })` already powers Upcoming; `listIssues` returns `targetDate`/`targetResolution`.
Grouping (target-only open issues, keyed by token, sorted by `fuzzyEnd` then by resolution, relative headings
"This month"/"Next month"/"This quarter"/"This year") is a pure function in `lib/issueOrder.ts`, unit-tested.
Overdue target-only issues merge into the existing Overdue group. Keyboard navigation already treats groups
generically.

Issues with only a target date are invisible to the 500-issue window's other consumers (week board places by
due date; target-only issues fall into its Unscheduled column as today).

### Picker: one component, two shells

`components/FuzzyDatePicker.tsx`: `value` (token | null), `onChange`, `resolutions` (allowed tabs), `label`,
`children` (trigger), like `Picker`. Desktop: `Popover`; phone: `PhoneModal` (titled with `label`), matching the
screenshots. Tabs are `Tabs` with horizontal scroll on phones. Day reuses `monthGrid()` from `lib/dates.ts`;
Month/Quarter/Half are fixed grids with year arrows; Year is a short scrolling list around the current year. The
current value is highlighted; today's day/month/quarter is marked with the primary color (token, not raw color).

Range chip (`components/DateRangeChip.tsx`, phone): one `Chip` reading `formatRange(start, target)` or the
placeholder "Target date"; tapping opens a `DropdownMenu` with "Start date" / "Target date" (with "Add …" when
unset) that opens the picker from `onCloseAutoFocus` (the menu's focus return would otherwise dismiss it, as
with reminders). Desktop sidebars get two `Field`s, each a `FuzzyDatePicker` with a `Button` trigger.

### Obsidian: a `target` property, merged per field

`note.ts` adds `targetDate` to the snapshot/fields (`target` frontmatter, token string; YAML may parse `2026` as a
number, so the reader stringifies before `parseFuzzy`); an invalid or day-resolution value is treated as
"unparseable field" → the field is left out of the patch and the note isn't rewritten for it. `merge.ts` adds
`targetDate` to `FIELDS`. `ConnectorContext`'s issue types gain `targetDate`. Idempotent rendering is preserved:
an unchanged token renders the original bytes.

## Risks / Trade-offs

- [YAML coerces `target: 2026` to a number and `target: 2026-11` stays a string, but `target: 2026-10-15` may
  parse as a date object depending on schema] → read with the `yaml` Document's raw scalar source (as `due` is
  handled) and stringify; covered by a note test for each resolution.
- [An MCP client sending `targetDate: "2026-Q4"` to an old server] → single-user deploy; server and MCP ship
  together.
- [Clients sorting by the returned token string] → all current client sorts are found by grep
  (`targetDate` in web) and switched to `fuzzyEnd`; server sorts use the anchor column.
- [`today` on the server vs. the browser near midnight] → same trade-off the calendar feed and Overdue already
  accept; a parked issue appears at most a few hours late.
- [Day-resolution start on a project with a target in the same day/period] → allowed by design (≤, not <).

## Migration Plan

One Drizzle migration (`pnpm db:generate`): create enum `date_resolution`; add `start_date date`,
`start_resolution date_resolution not null default 'day'`, `target_resolution … default 'day'` to `projects` and
`initiatives`; add `target_date date`, `target_resolution … default 'day'` to `issues`. Additive and nullable, so
existing rows are valid (day-resolution targets) and rollback is dropping the columns. Applied at boot by
`runMigrations()`; the hosted database picks it up on deploy.
