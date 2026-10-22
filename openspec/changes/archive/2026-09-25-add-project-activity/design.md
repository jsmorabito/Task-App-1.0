# Design

## Context

Comments today are issue-only (`comments.issue_id`, `services/issues.ts#addComment`), and the issue
timeline (`IssueActivity`) is per-issue. The project page (`ProjectDetailPage.tsx`, ~770 lines) is one
scrolling page with no tabs, routed at `project/:id` in `App.tsx`. Milestone progress already counts
`completed` over non-canceled issues (`services/milestones.ts#listMilestones`); project progress reuses
the same definition. Dates are local-calendar strings (`lib/dates.ts`, never `toISOString()`). See
proposal.md for motivation.

## Goals / Non-Goals

**Goals:**

- Comments and updates as first-class, separately typed rows, merged only at read time.
- A stable progress delta on each update, independent of later deletions.
- Route-driven tabs that fit the existing `ViewSwitch` pattern and the phone layout.

**Non-Goals:**

- A generic polymorphic "comments on anything" table; issue comments are untouched.
- Live push of new entries (Claude posting over MCP shows on the next refetch / window focus, like the
  inbox's polling story; no polling added here).

## Decisions

**Two tables, not one.** `project_updates` (`health`, `body`, `progress`, `previous_progress`,
`previous_at`, `source`, `created_at`) and `project_comments` (`body`, `source`, `created_at`), both with
`project_id → projects ON DELETE CASCADE` and an index on `(project_id, created_at)`. Updates have
required structure a comment doesn't, and a single table with nullable columns would push that
validation into code. The feed is a two-query merge sorted in memory (limit 200 each, merged, sliced to
200), which is trivially cheap for a single-user app. _Alternative:_ one `project_activity` table with a
`kind` column — rejected for the nullable columns; a `UNION` view would also fight Drizzle's typing.

**Progress is snapshotted, computed in the service.** `createProjectUpdate` runs in one transaction: count
non-canceled and completed issues for the project (same join as `listMilestones`), read the newest
existing update, insert the row with `progress`, `previous_progress` and `previous_at` copied from that
update. Copying (rather than joining to the "previous row" at read time) is what keeps the delta correct
after the earlier update is deleted (spec scenario). `progress` is an integer 0–100, `Math.round`. No
issue-change hooks: the number is only sampled when an update is posted. _Alternative:_ store nothing and
recompute at read — rejected, a history of progress needs the values as they were.

**Composer context is a query, not client math.** `projectActivity.composer({ projectId })` returns
`{ progress, lastUpdate: { progress, createdAt } | null }` so the preview matches exactly what posting
will record, on both web and MCP. The target-date state ("Due today", "Due in 3 days", "2 days
overdue") is derived client-side from `project.targetDate` with a new `lib/dates.ts` helper, since it is
pure presentation of a local-calendar date.

**Health is a Postgres enum** `project_health` (`on_track`, `at_risk`, `off_track`), mirrored by a
`projectHealthValue` zod enum in `schemas.ts`, like `projectStatus`/`projectStatusValue`. Web metadata
(label, token color) goes in `lib/meta.ts`. Colors use existing tokens only: on track → `completed` (green), at risk → `urgent` (orange), off track → `destructive` (red); all three already exist for both themes, so no new tokens.

**Author is `source`**, exactly like `comments.source` and `issue_history.source`: `user`, `mcp`. The
feed renders it with the existing `Actor` component. There is no user table, so no avatar; a small
tile with the initial stands in.

**Tabs are nested routes.** `App.tsx`: `project/:id` becomes a layout route (`ProjectDetailPage`) with
children `index` (Overview), `activity`, `issues`; an `<Outlet context>` passes the project. The tab
strip reuses the `ViewSwitch` approach — Radix `Tabs` with `value` derived from `pathname` and each
trigger a `NavLink asChild` — so back/forward and open-in-new-tab keep working. The existing page is
split: header (title), tab strip and sidebar stay in the layout; Overview = description + milestones;
Issues = the grouped issue list and "New issue"; Activity = new. Data queries that today live in
`ProjectDetailPage` (issues, milestones) move into the tab that uses them, except that both Overview
and Issues need milestones — they share the cached `milestone.list` query. On phones the tab strip is a
scrollable pill row under the property chips, and Activity's composer sits at the top of the tab
(the keyboard behaves like any inline field; the floating-composer pattern of the issue page isn't
needed).

**Feed rendering.** Newest first, grouped by `Intl` month; the current month has no heading, others show
"August" (same year) or "August 2025". Comment = card with author · date, body (`whitespace-pre-wrap`),
delete in a "…" menu with `confirm()`, like milestones. Update = the same card with a health badge before
the author, and a "Progress since <date> 47% → 62%" line (or "Progress 62%" when `previous_progress` is null).
Composer = a card with a `Tabs`-style two-mode switch; Update mode adds a health picker (existing
`Picker`/`PickerField`), the progress + due-date line, "Post update"; Comment mode a `Textarea` and
"Comment". Cmd/Ctrl+Enter posts, guarded with `e.currentTarget.contains(e.target)` because the health
popover bubbles through portals (CLAUDE.md).

**Query invalidation.** Post/delete invalidate `projectActivity.pathFilter()` only; issue changes do not
invalidate the composer query, so the composer refetches on mount and on window focus (React Query
default), which is when the owner is about to post.

**MCP.** `list_project_activity`, `add_project_comment`, `post_project_update` in `mcp-tools.ts`,
calling the service with source `'mcp'`; `inputSchema` shapes come from `schemas.ts` so tRPC and MCP
agree. Delete is web-only.

## Risks / Trade-offs

- [Progress is a sample, not a series] → Only updates carry it; documented. A chart is a later change.
- [200-entry cap hides older history] → Fine for one owner; add cursor pagination when it bites.
- [Splitting a 770-line page can regress phone/desktop layout] → Move code, don't rewrite; verify both
  layouts in the browser at desktop and 375px widths, and keep milestone drag-and-drop working.
- [Existing links to `/project/:id` now land on Overview, not on issues] → Accepted; the issues are one
  tab click away and Overview is the Linear default.

## Migration Plan

`pnpm db:generate` writes an additive migration (new enum, two tables); it applies on boot via
`runMigrations()`. On Supabase the RLS lockdown in `db/migrate.ts` covers the new tables automatically.
Rollback = drop the two tables and the enum; nothing else references them.
