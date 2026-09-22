# Tasks

## 1. Schema

- [x] 1.1 In `apps/server/src/db/schema.ts`, add `updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()` to the `projects` table definition, and add `projectsRelations = relations(projects, ({ many }) => ({ issues: many(issues) }))`; verify by reading the file back and confirming both additions compile (`pnpm typecheck`, task 6.1, covers this).
- [x] 1.2 Run `pnpm db:generate` and verify a new migration file is written under `apps/server/src/db/migrations/` adding the `updated_at` column to `projects` (no other unrelated diffs).
- [x] 1.3 Run `pnpm db:up` then start the server (`pnpm dev` or the API alone) and verify the migration applies cleanly on boot with no errors.

## 2. Service layer

- [x] 2.1 In `apps/server/src/services/schemas.ts`, add `createProjectInput` (`name: z.string().trim().min(1)`, `description?: z.string()`, `status?` project-status enum, `targetDate?` date string), `updateProjectInput` (all fields optional; `description`/`targetDate` nullable-optional to allow clearing, matching `updateIssueInput`'s convention), and `listProjectsInput` (optional `status` filter), plus a `projectRef = z.uuid()` schema; verify types export cleanly with `pnpm typecheck`.
- [x] 2.2 Create `apps/server/src/services/projects.ts` with `listProjects(filter?)`, `getProject(id)` (throws `NotFoundError` like `getIssue` does for unknown ids), `createProject(input)`, `updateProject(id, patch)`, `deleteProject(id)` — no nested issue fetch in `getProject` (project pages call `listIssues({ projectId })` separately, per design.md).
- [x] 2.3 Skipped: no DB-backed test exists anywhere in this server test suite today (auth.test.ts and connection.test.ts are pure-unit; `services/issues.ts`, far more complex, has no dedicated test either) and there's no scratch-database harness to build on — asked the user, who chose to rely on task 7.3's manual E2E walkthrough instead of standing up new test infrastructure for this change.

## 3. tRPC

- [x] 3.1 Create `apps/server/src/trpc/routers/project.ts` exporting `projectRouter` with `list`, `get`, `create`, `update`, `delete` procedures, each a thin call into `services/projects.ts` (mirror `trpc/routers/issue.ts`'s shape).
- [x] 3.2 Remove the inline `projectRouter` from `apps/server/src/trpc/routers/team.ts` (lines defining it and its now-unused `projects` import from `schema`), and update `apps/server/src/trpc/index.ts` to import `projectRouter` from the new file.
- [x] 3.3 Verified with `pnpm typecheck` (all 3 packages pass) and by exercising every procedure directly against the running dev API with curl (`project.list`, `.create`, `.get`, `.update` clearing `targetDate`, `.delete`), plus confirming `issue.list({ projectId })` and `issue.create({ projectId })` work and that deleting a project leaves its issue intact with `projectId: null` (the spec's core invariant).

## 4. MCP tools

- [x] 4.1 In `apps/server/src/mcp-tools.ts`, add `list_projects`, `get_project`, `create_project`, `update_project` tools using the schemas from task 2.1 and the service functions from task 2.2, following the existing issue-tool pattern (description strings, `json()` wrapper).
- [x] 4.2 Verified with a scripted stdio JSON-RPC client against `pnpm --silent mcp`: `create_project`, `list_projects`, `get_project`, `update_project` all returned correct results.

## 5. Web: pickers and dialogs

- [x] 5.1 Add `PROJECT_STATUSES` (value/label/icon per `project_status` enum member) to `apps/web/src/lib/meta.ts`, following the existing `PRIORITIES` shape.
- [x] 5.2 Add `ProjectPicker` to `apps/web/src/components/IssuePickers.tsx`, mirroring `StatusPicker`'s lazy-fetch-on-open + `fallback` pattern (fetches `trpc.project.list`), including a "No project" option.
- [x] 5.3 Replace the inline project-picker code in `apps/web/src/routes/IssueDetailPage.tsx` (the `projectOptions` array and the `PickerField` block under `Field label="Project"`) with `<ProjectPicker>`; verify visually that changing an issue's project still works.
- [x] 5.4 Create `apps/web/src/components/CreateProjectDialog.tsx` (name, description, status via `PROJECT_STATUSES` + `PickerField`, target date via `<Input type="date">`), following `CreateIssueDialog`'s dialog/mutation structure.
- [x] 5.5 Add an optional `defaultProjectId` prop to `CreateIssueDialog` (same pattern as `defaultTeamKey`/`defaultDueDate`) so it can pre-fill the project when opened from a project's own page.

## 6. Web: pages, routing, nav

- [x] 6.1 Create `apps/web/src/routes/ProjectListPage.tsx`: fetches `trpc.project.list`, groups by status (like `IssueListPage` groups by workflow state type), each row links to `/project/:id`, with a "+" that opens `CreateProjectDialog`.
- [x] 6.2 Create `apps/web/src/routes/ProjectDetailPage.tsx`: editable name/description (blur-to-save, matching `IssueDetailPage`'s title/description fields), status via `PickerField` + `PROJECT_STATUSES`, target date via `<Input type="date">`, a delete button (confirm, then navigate to `/projects`), and a read-only issue list below fed by `trpc.issue.list.queryOptions({ projectId })` (status icon, identifier, title, due date — no keyboard nav, see design.md), plus a "+" that opens `CreateIssueDialog` with `defaultProjectId` set.
- [x] 6.3 Add `<Route path="projects" element={<ProjectListPage />} />` and `<Route path="project/:id" element={<ProjectDetailPage />} />` to `apps/web/src/App.tsx`.
- [x] 6.4 Add a "Projects" `NavLink` to the sidebar `<nav>` in `apps/web/src/routes/Layout.tsx`, right after "All issues".
- [x] 6.5 Add "Go to Projects" (navigation) and "New project" (action, `opensDialog: true`) commands to `apps/web/src/components/CommandPalette.tsx`, following the existing command patterns; wire "New project" through `Layout.tsx` the same way `onCreateIssue` is wired today.

## 7. Verification

- [x] 7.1 Run `pnpm typecheck` across all packages and fix any errors. All 3 packages pass clean.
- [x] 7.2 Run `pnpm test` and confirm the new project service tests (task 2.3) and all existing tests pass. 43/43 existing tests pass (task 2.3 itself was skipped — see above).
- [x] 7.3 Start the app (`pnpm go`) and manually walk the full flow in the browser: create a project from the Projects page, assign an existing issue to it from the issue detail page, confirm it appears in the project's issue list, change the project's status and target date, create a new issue directly from the project page, then delete the project and confirm its issues remain (now unassigned) rather than being deleted. Walked end to end against a scratch database (API :4101, web :3101): every step passed; after the delete both issues still existed with `project_id` NULL and the projects table was empty.
