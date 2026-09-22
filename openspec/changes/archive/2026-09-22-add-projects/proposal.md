# Proposal

## Why

Issues can already be filed against a project (`issues.projectId` and the `projects` table exist in the
schema, and a minimal `project.list`/`project.create` tRPC endpoint already runs), but there is no way to
see or manage that structure: no Projects page, no project detail view, no create-project dialog, and no
MCP tools, so the owner can't group issues into a Linear-style project or track a project's status/target
date from the app. This closes that gap end-to-end (schema → service → tRPC → MCP → web UI), matching how
issues are already built through the service layer.

## What Changes

- Add `services/projects.ts` with `listProjects`, `getProject`, `createProject`, `updateProject`,
  `deleteProject` — the single place project business logic lives, per the service-layer rule.
- Add `createProjectInput` / `updateProjectInput` / `listProjectsInput` to `services/schemas.ts`, shared
  between tRPC and MCP (same pattern as issue schemas).
- Replace the inline `projectRouter` currently defined in `trpc/routers/team.ts` (list/create only, talks
  to the DB directly) with `trpc/routers/project.ts`: thin `get`/`list`/`create`/`update`/`delete`
  procedures that call the new service, mirroring `trpc/routers/issue.ts`. **BREAKING** for any existing
  caller of `project.create` relying on its current (schema-incomplete) input shape — there are none yet
  outside this app.
- Add MCP tools `list_projects`, `get_project`, `create_project`, `update_project` in `mcp-tools.ts`,
  reusing the same schemas, following the existing issue-tool pattern.
- Schema: add `projects.updatedAt` (issues already has one; projects doesn't) and the missing
  `projects -> many(issues)` relation (only the reverse `issues -> project` direction exists today). No
  `lead` field — see design.md for why.
- Web: extract `ProjectPicker` into `components/IssuePickers.tsx` (mirrors `StatusPicker`'s
  lazy-fetch-on-open + `fallback` pattern) and use it on `IssueDetailPage`, replacing the current
  hand-built inline picker there.
- Web: add `routes/ProjectListPage.tsx` (all projects, grouped by status) and
  `routes/ProjectDetailPage.tsx` (name/description/status/target date, editable, plus the project's own
  issue list), routed at `/projects` and `/project/:id` in `App.tsx`.
- Web: add `components/CreateProjectDialog.tsx` (name, description, status, target date), following
  `CreateIssueDialog`'s dialog/mutation pattern, launched from the Projects page and reachable from the
  command palette.
- Web: add a "Projects" entry to the sidebar nav in `Layout.tsx`.

## Capabilities

### New Capabilities

- `projects`: creating, listing, viewing, updating and deleting projects, and assigning issues to a
  project, across the service layer, tRPC, MCP, and the web UI.

### Modified Capabilities

(none — no existing spec covers project or issue behavior today; the `issue.projectId` assignment
behavior is new spec surface, not a change to an existing documented requirement, and is covered under the
new `projects` capability above)

## Non-goals

- Cycles (a separate, currently schema-only, unbuilt Linear concept) — out of scope.
- A project "lead"/owner field — this is a single-user app with no `users` table; there is no natural
  value to assign there yet (see design.md).
- Drag-and-drop project boards or a Kanban-style project view — the list/detail pages are enough for v1.
- Obsidian sync of projects — the Obsidian connector only syncs issues today; extending it is a separate
  change.
- Multi-user assignment or permissions on projects.

## Impact

- **Front doors affected**: web UI (new pages/components, nav entry) and MCP (new tools). Connectors are
  unaffected — no connector reads or writes projects.
- **Schema changes**: yes — `apps/server/src/db/schema.ts` gains `projects.updatedAt` and the
  `projects -> many(issues)` relation; requires `pnpm db:generate` for a new migration. `projects` table,
  `project_status` enum, and `issues.projectId` already exist and are unchanged.
- **Code affected**: `apps/server/src/db/schema.ts`, new `apps/server/src/services/projects.ts`,
  `apps/server/src/services/schemas.ts`, `apps/server/src/trpc/routers/team.ts` (remove inline router),
  new `apps/server/src/trpc/routers/project.ts`, `apps/server/src/trpc/index.ts` (swap registration),
  `apps/server/src/mcp-tools.ts`, `apps/web/src/App.tsx`, `apps/web/src/components/IssuePickers.tsx`,
  `apps/web/src/routes/IssueDetailPage.tsx`, new `apps/web/src/routes/ProjectListPage.tsx` and
  `ProjectDetailPage.tsx`, new `apps/web/src/components/CreateProjectDialog.tsx`,
  `apps/web/src/components/Layout.tsx`, and `apps/web/src/components/CommandPalette.tsx` (add a "New
  Project" / "Go to Projects" command).
