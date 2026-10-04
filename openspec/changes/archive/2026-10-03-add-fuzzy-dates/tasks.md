# Tasks

## 1. Shared fuzzy-date module

- [x] 1.1 Create `packages/shared` (`@task-app/shared`, `exports: { "./fuzzy-date": "./src/fuzzy-date.ts" }`, `typecheck` and `test` scripts, tsconfig like `packages/connectors`) and add it as a `workspace:*` dependency of server, web and connectors; verify `pnpm install` and `pnpm typecheck` pass
- [x] 1.2 Implement `parseFuzzy`, `toToken`, `fuzzyStart`, `fuzzyEnd`, `isOverdue`, `startsAfter`, `formatFuzzy`, `formatRange` (local-calendar strings, no `toISOString()`) with a `node:test` suite covering every scenario in `specs/fuzzy-dates` (each resolution, invalid tokens incl. `2026-02-30` and `2026-Q5`, bounds of `2026-Q4`, overdue on 12-31 vs 01-01, labels this year / other year, the range label); verify `pnpm test`

## 2. Schema and migration

- [x] 2.1 Add the `date_resolution` pgEnum and the columns (`projects`/`initiatives`: `start_date`, `start_resolution`, `target_resolution`; `issues`: `target_date`, `target_resolution`; resolutions `notNull().default('day')`) to `apps/server/src/db/schema.ts`; run `pnpm db:generate` and verify the migration is additive only (one enum, nullable dates, defaulted resolutions)

## 3. Projects and initiatives (server)

- [x] 3.1 In `services/schemas.ts`, add a shared `fuzzyToken` zod type (refined with `parseFuzzy`), use it for project/initiative `targetDate` and new `startDate` (nullable on update); keep milestones on `dateString`; verify `pnpm typecheck`
- [x] 3.2 Convert at the service boundary in `services/projects.ts` and `services/initiatives.ts` (token → anchor + resolution on write, anchor + resolution → token on every read incl. list, `get`, initiative project rows and `listNextActions`), and enforce start ≤ target against the merged row with a `BadRequestError`; verify with `projects`/`initiatives` `*.db.test.ts` cases: create with a range, existing `YYYY-MM-DD` reads back unchanged, clear start keeps target, start after target rejected (on create and on a one-sided update), same period allowed
- [x] 3.3 Update the project and initiative MCP tool descriptions/inputs in `mcp-tools.ts` (`startDate`, `targetDate` token formats, resolutions in results); verify by calling `update_project` with `targetDate: "2026-H2"` through `pnpm mcp` or `/mcp`

## 4. Issue target date (server)

- [x] 4.1 Add `targetDate` (token, day rejected, nullable on update) to the issue create/update schemas, write/read it in `services/issues.ts` (`createIssue`, `updateIssue`, `getIssue`, `listIssues`), and verify in an issues db test: create with `2026-11`, `2026-11-12` rejected, clear, title-only update keeps it, due date changes leave it untouched and vice versa
- [x] 4.2 Add `targetDate` to the history snapshot and diff in `history-diff.ts` (field `target`, token `from`/`to`), with cases in `history-diff.test.ts` (set, change, clear, burst coalescing back to the start deletes); verify `pnpm test`
- [x] 4.3 Add `targetDate` to `create_issue` / `update_issue` in `mcp-tools.ts` and to `get_issue` / `list_issues` output; verify an MCP-created issue with `2027-Q1` shows source `mcp` in its history
- [x] 4.4 Add `targetDate` to the `ConnectorContext` issue types (`packages/connectors/src/types.ts`) and to `upsertFromExternal`'s untouched fields (a re-sync never overwrites it); verify `pnpm typecheck`

## 5. Next actions

- [x] 5.1 Add a pure `isParked(candidate, today)` beside `nextActionOrder` (unstarted and `startsAfter(target, today)`), with unit tests for the four new spec scenarios (future target parked, current/past eligible, started never parked, becomes eligible on the period's first day)
- [x] 5.2 In `listNextActions()`, select the issue target, exclude parked issues before picking, and return `parkedCount`; extend `next-actions.db.test.ts` with the parked-count scenario; verify `pnpm test` with `TEST_DATABASE_URL`
- [x] 5.3 Show the parked count on rows with "No next action" in `NextActionsPage` (text, e.g. "2 later"), next to the backlog count; verify in the browser with a project whose only issues target next year

## 6. Obsidian

- [x] 6.1 Add `targetDate` ↔ `target` frontmatter to `note.ts` (stringify YAML scalars; invalid or day-resolution → field left out, note untouched) and to `FIELDS` in `merge.ts`; add note/merge tests: each resolution round-trips, `target: 2026` (number) parses, `target: soon` is ignored, unchanged token re-renders identical bytes; verify `pnpm test`

## 7. Web: picker and labels

- [x] 7.1 Build `components/FuzzyDatePicker.tsx` (tabs for the allowed resolutions, Day via `monthGrid`, Month/Quarter/Half grids and a Year list with year navigation, Clear; `Popover` on desktop, `PhoneModal` on phones; tokens only, no raw colors; `cursor-pointer` on cells for Humongous) and verify in the browser at desktop and phone widths, in light, dark and Console
- [x] 7.2 Build `components/DateRangeChip.tsx` (phone chip reading `formatRange`, menu "Start date" / "Target date" opening the picker from `onCloseAutoFocus`); verify on a phone viewport that adding a start date to a target-only project reads `Jun 29 → H2 2026`

## 8. Web: projects and initiatives

- [x] 8.1 Project page: desktop Start date + Target date fields with `FuzzyDatePicker`, phone `DateRangeChip` replacing the target `DateChip`; `CreateProjectDialog` gets both; `ProjectListPage` and `InitiativeDetailPage`'s project rows use `formatFuzzy`; `ProjectActivity`'s due label uses the fuzzy overdue rule (period label until overdue); verify in the browser
- [x] 8.2 Initiative page, list and `CreateInitiativeDialog` likewise; `InitiativeListPage`'s comparator sorts by `fuzzyEnd`; grep `apps/web/src` for remaining `targetDate` readers of projects/initiatives and confirm each formats/sorts via the shared module; verify in the browser and `pnpm typecheck`

## 9. Web: issue target

- [x] 9.1 Issue page: Target date control next to Due date on desktop and as a chip in `IssuePhoneView` (picker without Day); `CreateIssueDialog` and `CreateIssueSheet` get it; `IssueActivity` renders `target` history rows with `formatFuzzy`; verify by setting, changing and clearing a target in the browser and checking the activity lines
- [x] 9.2 Upcoming List: a pure grouping helper in `lib/issueOrder.ts` (target-only open issues by token, ordered by `fuzzyEnd`, relative headings, missed targets into Overdue) with unit tests for the spec scenarios; wire it into `UpcomingPage` after the dated days; verify keyboard `j`/`k` crosses the new groups

## 10. Wrap-up

- [x] 10.1 Add a short "Fuzzy dates" section to CLAUDE.md (storage as anchor + resolution, the token wire format, `@task-app/shared`, issue target vs due, parked in Next actions) and verify `pnpm format` leaves it clean
- [x] 10.2 Run `pnpm typecheck` and `pnpm test` (with `TEST_DATABASE_URL` for the db tests) and confirm both pass
