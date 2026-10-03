# Proposal

## Why

Planning happens at different levels of precision. "I want to do this next month" or "this is an H2 thing"
can't be recorded today: issues only have an exact due date (which puts them on a specific day of the week
board), and projects and initiatives only have an exact target date and no start date. Linear solves this
with start dates and fuzzy target dates (month, quarter, half-year, year). This change brings that model
over, fitted to how this app already uses due dates.

## What Changes

- A **fuzzy date**: a date with a resolution of `day`, `month`, `quarter`, `half` or `year`, written as
  one token: `2026-10-15`, `2026-11`, `2026-Q4`, `2026-H2`, `2026`. It is shown as a short label
  (`Oct 15`, `Nov`, `Q4 2026`, `H2 2026`, `2026`) and counts as overdue only after its whole period has ended.
- **Projects and initiatives** get a **start date** and their existing **target date** becomes fuzzy. Both
  accept any resolution. Start must not be after target. The UI shows the two together as a range
  (`Jun 29 → H2 2026`). Exact dates in existing data and existing day-only inputs keep working unchanged.
- **Issues** get a fuzzy **target date** of month, quarter, half-year or year: roughly when the owner
  means to do it. It is separate from the **due date**, which is unchanged: an exact day that places the
  issue on the week board, Upcoming and the calendar feed. Issues get **no** start date.
- One shared **fuzzy date picker**, after Linear's: Day / Month / Quarter / Half-year / Year tabs, offering
  only the resolutions the field allows, plus Clear. It is a popover on desktop and a modal card on phones.
  On phones, a project or initiative has one date chip whose menu offers "Start date" / "Target date".
- **Upcoming** (List view) adds groups after the dated days for open issues that have a target but no due
  date, one per target period ("This month", "Next month", "Q1 2027", …). An issue whose target period has
  ended joins Overdue.
- **Next actions**: an issue whose target period hasn't started yet is not eligible, so a target date also
  parks a task until later. Each project row reports how many issues are parked this way.
- **Issue activity** records target changes. **Obsidian** syncs the target as `target: 2026-Q4`
  frontmatter, merged per field like `due`.
- **MCP**: `create_issue` / `update_issue` take `targetDate`; the project and initiative tools take
  `startDate`, and their `targetDate` accepts any token. Results carry each date's resolution.

Front doors: **web UI**, **MCP** and **connectors** (Obsidian). **Schema changes:** a `date_resolution` enum;
`projects` and `initiatives` gain `start_date`, `start_resolution` and `target_resolution`; `issues` gains
`target_date` and `target_resolution`.

## Non-goals

- Start dates on issues, and a defer date in general (the target date already parks an issue in Next actions).
- Fuzzy due dates. Due stays an exact day, so the week board, month grid, calendar feed, reminders and
  `placeIssues` don't change.
- Fuzzy or start dates on milestones and recurring issues (milestones stay an exact target date).
- A timeline / roadmap view of the ranges.
- Showing the issue target in list rows, the week board or the right-click menu; filtering or sorting
  issue lists by target.
- Relative targets that roll forward ("next month" is stored as a fixed month).
- Putting targets in the calendar feed.

## Capabilities

### New Capabilities

- `fuzzy-dates`: the fuzzy date value (resolutions, token format, labels, period start/end, overdue rule)
  and the picker used to set one.
- `issue-target-dates`: an issue's fuzzy target date: setting it (web, MCP), its relation to the due date,
  activity history, Upcoming groups and Obsidian sync.

### Modified Capabilities

- `projects`: projects gain a start date; the target date becomes fuzzy; start ≤ target.
- `initiatives`: initiatives gain a start date; the target date becomes fuzzy; start ≤ target.
- `next-actions`: issues with a target period in the future are not eligible; rows report the parked count.

## Impact

- `apps/server/src/db/schema.ts` + a generated migration.
- A new pure module for fuzzy dates (parse, format, period bounds), shared by the server, the web app and the
  Obsidian connector, in a new small workspace package.
- Server: `services/schemas.ts`, `services/issues.ts`, `services/projects.ts` (incl. `listNextActions`),
  `services/initiatives.ts`, `services/next-actions-order.ts` or its caller, `history-diff.ts`,
  `mcp-tools.ts`, the connector context's issue shape.
- Connectors: Obsidian `note.ts` / `merge.ts`.
- Web: a new `FuzzyDatePicker` and date-range chip; project and initiative detail pages, list pages and create
  dialogs; issue detail (desktop + `IssuePhoneView`), `CreateIssueDialog` / `CreateIssueSheet`;
  `UpcomingPage`; `NextActionsPage`; `IssueActivity`; `ProjectActivity`'s due label.
- CLAUDE.md: a short section on fuzzy dates.
