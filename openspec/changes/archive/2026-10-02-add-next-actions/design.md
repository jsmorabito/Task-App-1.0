# Design

## Context

Projects (`projects`: name, Markdown description, `project_status`, target date) and their issues
already exist, with ordered milestones (`project_milestones.sortOrder`) and typed workflow states per
team (`workflow_states.type`, `position`). Every team gets Backlog / Todo / In Progress / Done /
Canceled by default, but statuses are per team and renameable, so code must go by `type` and
`position`, never by name. A project's issues can belong to several teams.

`issues.sortOrder` exists but is the week board's per-day order (renumbered by `placeIssues()`, reset
by a due-date change), so it can't double as a project sequence. `createIssue` defaults to the team's
first backlog state, which is _not_ eligible as a next action. Requirements are in
`specs/next-actions/spec.md` and `specs/projects/spec.md`.

## Goals / Non-Goals

**Goals:**

- One query computes every started project's next action; the web view and MCP share it.
- Completing, quick-adding and goal edits go through the existing service functions (`updateIssue`,
  `createIssue`, `updateProject`), so history, events, Obsidian sync and the inbox keep working.

**Non-Goals:**

- No stored "next action" pointer and no new issue column.
- No new bare-key shortcut (see Decisions).

## Decisions

### Derive with one query and a pure comparator

`listNextActions()` in `services/projects.ts` loads the started projects (ordered by
`target_date asc nulls last, name`), then in one query every non-trashed issue of those projects whose
state type is `backlog`, `unstarted` or `started`, left-joined to its milestone. In code it counts
backlog vs. eligible per project and picks the next action with `pickNextAction()` — the pure
`nextActionOrder` comparator in `services/next-actions-order.ts`:

1. started before unstarted
2. milestone `sortOrder`, no milestone last, then the milestone's `createdAt` (milestones break ties
   on `createdAt`, as `listMilestones` does)
3. priority with 0 (none) after 4 (low)
4. due date, none last
5. issue number, then id (numbers are only unique per team)

The comparator is the only definition of the order, unit-tested without a database; the query is
covered by `next-actions.db.test.ts` against a scratch DB.

_Alternatives:_ `DISTINCT ON (project_id)` in SQL (planned first) — it would need a second copy of the
order for the unit test and still a grouped count query; the rows involved (open issues of started
projects, single user) are few, so picking in code costs nothing and keeps one definition.

### The payload carries the "done" status

Each next action includes `doneStateId`: the first `completed` state by `position` of **that issue's
team**. The web's done button calls the existing `issue.update({ stateId })`, so no new mutation is
needed, and Undo calls it again with the previous `stateId` (also in the payload). MCP clients keep
using `update_issue({ state: "Done" })`.

_Alternative:_ a dedicated `completeIssue` service — not needed while the client already has the id,
and it would duplicate `updateIssue`'s history/event handling.

### Quick-add is a service function, not the generic create

`project.quickAdd({ projectId, title })` calls `addProjectIssue()` in `services/projects.ts`, which
picks the team and state server-side and then calls `createIssue(…, 'user')`:

- **Team:** the team of the project's most recently created non-trashed issue; for a project with no
  issues, the first team in `listTeams()` order.
- **State:** that team's first `unstarted` state by position; if it has none, its first `started`
  state; if neither, the create fails with a `BadRequestError` (a quick-added issue must be eligible).

The generic `issue.create` would put it in backlog, where it is invisible to this view.

### Goal column

`projects.goal text null`. Zod: `z.string().trim().max(200).regex(/^[^\r\n]*$/)` on create, the same
`.nullable()` on update; the service maps `''` to `null`. Added to the shared schemas, so tRPC and
the MCP project tools pick it up with no extra wiring. Not a history-tracked field (projects have no
history table).

### Web

- Route `/projects/next` → `NextActionsPage`; a `ProjectsSwitch` (List / Next actions) built on the
  existing `ViewTabs`, in both pages' headers. `BottomTabBar`'s Projects match already covers
  `/projects` exactly — extend it to `/projects/next`.
- Rows are `div`s (like `IssueRow`): project name `Link`, goal `InlineInput` (saves on blur/Enter via
  `project.update`, Escape reverts), then the next action — `StatusPicker`, `PriorityPicker`,
  identifier + title `Link` — then a done `Button` (check icon, tooltip "Mark done") and a "+" that
  expands an inline quick-add input under the row. Done and "+" show on hover/selection on desktop,
  always on phones (`useIsPhone()`).
- Empty state: `Badge` "No next action" (+ "· 3 in backlog"), plus the "+" — text carries the meaning
  in Console.
- Done: optimistic update of the `project.nextActions` cache (row shows the issue struck through /
  removed), then invalidate to fetch the promoted issue; `toast('Done', { action: Undo })`. Picker
  changes and quick-add invalidate `project.nextActions` too, and `issue.*` mutations elsewhere
  already invalidate broadly enough that returning to the view refetches.
- Keyboard: `useListNavigation({ ids: projectIds, onOpen })` — Enter opens the next action (or the
  project when there is none), `s`/`p` open the next action's pickers via `pickerProps`. The page is
  keyed by `location.key` like `IssueListPage`. **No new key for "done"**: `s` → Done already
  completes it, and a new bare key would need its own suspension and `?` sheet entry for little gain.
- Project page: the goal as an `InlineInput` under the title (desktop and phone branches).

## Risks / Trade-offs

- [Derived order may not match intent] → priority and milestones are the levers; a manual queue is
  the documented follow-up if it's not enough.
- [Many started issues in one project all compete] → started-first then the same ordering keeps it
  deterministic; the eligible count on the row shows there is more.
- [Quick-add team guess is wrong for a multi-team project] → the issue is created in a sensible team
  and can be moved from its page; the guess rule is simple and documented.
- [Stale view after edits elsewhere (MCP, Obsidian)] → same as other pages: refetch on focus/mount;
  no push channel yet.

## Migration Plan

`pnpm db:generate` adds the nullable `goal` column; applied on boot by `runMigrations()`. No backfill.
Rollback: drop the column (nothing else depends on it).
