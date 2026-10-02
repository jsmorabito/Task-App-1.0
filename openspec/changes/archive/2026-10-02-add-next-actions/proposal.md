# Proposal

## Why

Projects say where work is going but not what to do next: answering "what's the next step on each
active project?" means opening every project's Issues tab and scanning it. A GTD-style "Next actions"
view answers that at a glance, and lets Claude answer it too ("what should I work on?").

## What Changes

- Projects get a **goal**: a short, one-line desired outcome, separate from the Markdown description.
  Settable on create/update (web and MCP), shown and editable on the project page.
- Each project has a **derived next action**: the first of its open issues (not backlog, completed,
  canceled or trashed), with started issues first, then by milestone order, priority, due date and
  issue number. Nothing is stored; completing the next action makes the following one appear.
- A **Next actions view** at `/projects/next`, switched from the Projects list by a List / Next actions
  toggle: one dense row per `started` project with its name, goal (editable inline), next action
  (status picker, opens the issue) and a one-click "done" that completes it, with Undo. Projects with
  nothing eligible show a "No next action" badge (text, not color alone) and how many issues sit in
  the backlog. Each row can quick-add an issue to the project, which lands where it counts as a next
  action (an unstarted state). Keyboard navigation and a phone layout like the other lists.
- MCP gets `list_next_actions`; `create_project` / `update_project` accept `goal`.

Front doors: **web UI** and **MCP** (new tool, `goal` on the project tools). Connectors are unaffected.
**Schema changes:** one nullable column, `projects.goal`.

## Non-goals

- A manual per-project queue (`sequence_order` column, drag to reorder). The order is derived; a
  manual queue can be added later if the derived order proves wrong.
- Showing projects other than `started` (planned, paused, …) in the view.
- Sub-issue awareness (a parent with open sub-issues can still be the next action).
- Relations ("blocked by") influencing the order — relations have no UI yet.
- Team scoping of the view, and a sidebar entry of its own.
- Putting next actions into the inbox or the calendar feed.

## Capabilities

### New Capabilities

- `next-actions`: how a project's next action is derived, the Next actions view (complete, quick-add,
  edit goal, empty badge, keyboard, phone), and the `list_next_actions` MCP tool.

### Modified Capabilities

- `projects`: projects gain a goal (create, update, view, project page, MCP).

## Impact

- `apps/server/src/db/schema.ts` + a generated migration (`projects.goal`).
- `services/schemas.ts` (`goal` on create/update project; quick-add input), `services/projects.ts`
  (`listNextActions()`, quick-add), `trpc/routers/project.ts`, `mcp-tools.ts`.
- Web: new `routes/NextActionsPage.tsx`, a `ProjectsSwitch` in `components/ViewSwitch.tsx`, the route in
  `App.tsx`, `ProjectListPage` header, the project page's goal field, `BottomTabBar` matching, the
  `?` sheet (`lib/shortcuts.ts`) if a key is added.
- CLAUDE.md: a short section on Next actions.
