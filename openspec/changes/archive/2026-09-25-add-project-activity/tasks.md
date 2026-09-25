# Tasks

## 1. Schema and service

- [x] 1.1 Add the `project_health` enum and the `project_updates` and `project_comments` tables (+ relations, `(project_id, created_at)` indexes, cascade delete) to `apps/server/src/db/schema.ts`, and run `pnpm db:generate`; verify the new migration file contains only the enum and two tables
- [x] 1.2 Add zod inputs to `services/schemas.ts` (`projectHealthValue`, `addProjectCommentInput`, `postProjectUpdateInput`, `projectActivityRef` for delete ids) and verify `pnpm typecheck` passes
- [x] 1.3 Create `services/project-activity.ts`: `listProjectActivity` (merged, newest first, 200 cap), `getComposerContext`, `addProjectComment`, `postProjectUpdate` (transaction: progress count over non-canceled issues, copy previous progress/date from the newest update), `deleteProjectComment`, `deleteProjectUpdate`; not-found errors for unknown projects
- [x] 1.4 Add a pure `progressPercent(completed, total)` helper and unit tests (`project-activity.test.ts`, node:test): rounding, 0 issues → 0, canceled excluded is covered by the query so test the helper and the feed-merge/sort function; verify `pnpm test` passes

## 2. tRPC and MCP

- [x] 2.1 Add `trpc/routers/project-activity.ts` (`list`, `composer`, `addComment`, `postUpdate`, `deleteComment`, `deleteUpdate`, all `procedure`) and register it as `projectActivity` in the app router; verify the web types see it (`pnpm typecheck`)
- [x] 2.2 Add MCP tools `list_project_activity`, `add_project_comment`, `post_project_update` to `mcp-tools.ts` (source `'mcp'`); verify with `pnpm --silent mcp` or the HTTP `/mcp` endpoint that the tools list and a post/list round trip works against a scratch database
- [x] 2.3 Verify end-to-end against a scratch DB (env overrides, not the real one): first update has no previous progress, second records the first's progress and date, deleting the first leaves the second's previous values, deleting the project cascades

## 3. Project page tabs

- [x] 3.1 Convert `project/:id` in `App.tsx` to a layout route with `index`, `activity` and `issues` children; move the title/sidebar/tab strip into the layout and pass the project through `Outlet` context
- [x] 3.2 Build the tab strip (Radix `Tabs` driven by `pathname`, `NavLink asChild`, like `ViewSwitch`) for desktop and a scrollable pill row for phones; verify reload, back/forward and direct URL keep the tab
- [x] 3.3 Split existing content: Overview = description + milestones (drag-and-drop still works), Issues = grouped issue list + "New issue" (milestone "+" still works); verify both layouts at desktop and 375px width and that nothing from the old page is lost

## 4. Activity UI

- [x] 4.1 Add health metadata (label, existing tokens `completed` / `urgent` / `destructive`) to `lib/meta.ts` and a `HealthIcon` to `components/Icons.tsx`; verify in light and dark
- [x] 4.2 Add `dueState(targetDate)` to `lib/dates.ts` ("Due today", "Due in N days", "N days overdue", none) with a test if `lib/dates.ts` has a test harness, otherwise cover it in the browser check
- [x] 4.3 Build `components/ProjectActivity.tsx`: composer (Comment / Update modes, health picker, progress + due line, Cmd/Ctrl+Enter, portal-safe key handling, disabled while pending) and the month-grouped feed with comment and update cards and a delete menu
- [x] 4.4 Wire queries/mutations (`projectActivity.*`), invalidating `projectActivity.pathFilter()` on post/delete; verify posting a comment and an update shows them at the top and clears the composer
- [x] 4.5 Phone layout for Activity (≥16px inputs, roomy cards, tabs strip) checked at 375px

## 5. Docs and verification

- [x] 5.1 Add a "Project activity" section to CLAUDE.md (tables, snapshot rule, tabs routing, MCP tools)
- [x] 5.2 Run `pnpm typecheck` and `pnpm test`, then `pnpm format` on changed files; verify all pass
- [x] 5.3 Walk the UI in the in-app browser against a scratch API/DB: post comment, post updates (progress delta, "Due today"), month grouping (seed an older row), delete, dark mode, phone width, and a Claude-posted (`mcp`) entry; capture a screenshot of the Activity tab
