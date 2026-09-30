# Tasks

## 1. Schema and service

- [x] 1.1 Add the `initiative_status` enum and the `initiatives`, `initiative_projects`, `initiative_labels` (unique `lower(name)`) and `initiative_label_links` tables with relations and cascades (`team_id` SET NULL) to `apps/server/src/db/schema.ts`, run `pnpm db:generate`, and verify the new migration only creates the enum and the four tables
- [x] 1.2 Add shared zod inputs to `services/schemas.ts` (`initiativeStatusValue`, `createInitiativeInput` with optional `projectIds`/`labels`, `updateInitiativeInput` with `null` clearing description/targetDate/teamId, `listInitiativesInput`, `initiativeProjectInput`) and verify `pnpm typecheck` passes
- [x] 1.3 Create `services/initiatives.ts`: list (status/team subtree/project filters), get (labels + projects with per-project progress), create (one transaction, team/project existence checks → `NotFoundError`), update (labels replace the set), delete, add/remove project (idempotent), list labels, and label resolution by name (`ON CONFLICT DO NOTHING` then select by `lower(name)`)
- [x] 1.4 Implement the grouped progress queries (by initiative for the list, by project for the detail) reusing `progressPercent()`, excluding canceled and trashed issues
- [x] 1.5 Add `services/initiatives.db.test.ts` (opt-in via `TEST_DATABASE_URL`, like `trash.db.test.ts`) covering the spec scenarios: defaults, full create, unknown team/project, team-subtree filter, label reuse across case and separation from issue labels, add twice / remove, progress rollup (the 50% case), trashed issue ignored, empty = 0%, deleting an initiative keeps projects, deleting a project unlinks it; verify it passes against a scratch database

## 2. tRPC and MCP

- [x] 2.1 Add `trpc/routers/initiative.ts` (`list`, `get`, `create`, `update`, `delete`, `addProject`, `removeProject`, `labels`, all `procedure`), register it as `initiative`, and verify the web package typechecks against it
- [x] 2.2 Add MCP tools `list_initiatives`, `get_initiative`, `create_initiative`, `update_initiative`, `add_project_to_initiative`, `remove_project_from_initiative` to `mcp-tools.ts` with descriptions matching the project tools' style (no delete tool); verify against a scratch database that the tools list and a create → add project → get round trip works

## 3. Web building blocks

- [x] 3.1 Add `INITIATIVE_STATUSES` to `lib/meta.ts` and `InitiativeStatusIcon` to `components/Icons.tsx` (delegating to `StatusIcon` shapes: proposed = backlog, planned = unstarted, active = started, completed, canceled); verify the five icons differ by shape in Default, Console and Humongous
- [x] 3.2 Add `InitiativeStatusPicker`, `TeamPicker` (indented by depth, "No team") and the "add" pickers `AddProjectPicker` / `AddInitiativePicker` (a caller-supplied trigger, the list fetched on first open, an exclude list) to `components/IssuePickers.tsx`, following `ProjectStatusPicker`/`ProjectPicker` (`ProjectPicker` itself is a current-value field, so it stays as is); verify desktop popover and phone modal both select and clear
- [x] 3.3 Move `LabelsChip` from `routes/IssuePhoneView.tsx` to `components/Labels.tsx` (it edits names only, so no label-source prop is needed) and add the desktop `LabelsField` beside it; verify the issue phone page's labels chip still adds and removes labels
- [x] 3.4 Add the `initiatives` 7×7 sprite to `NAV` in `lib/pixelArt.ts` and use lucide `Target` for the vector icon; verify it renders at 14px in the Humongous sidebar

## 4. Initiative pages

- [x] 4.1 Build `components/CreateInitiativeDialog.tsx` (name, description, status, priority, target date, team) following `CreateProjectDialog`, opening the new initiative's page on create; verify Cmd/Ctrl+Enter submits and a blank name is refused
- [x] 4.2 Build `routes/InitiativeListPage.tsx` at `/initiatives`: groups `active → planned → proposed → completed → canceled`, rows with status icon, name, priority, progress, target date (short, ISO in `title`), a "New initiative" button, empty state, and the phone layout (big title, round compose button, tall rows); verify at desktop width and 375px
- [x] 4.3 Build `routes/InitiativeDetailPage.tsx` at `/initiative/:id`: inline title and Markdown description, projects section (rows with status, name link, progress, target date, remove; "Add project" picker excluding linked ones), properties sidebar (status, priority, target date, team, labels, progress, delete with `confirm()` → `/initiatives`), and a phone branch (`PhoneHeader`, chips panel); verify every field saves and reloads correctly
- [x] 4.4 Register both routes in `App.tsx`; add the sidebar entry under Projects in `Layout.tsx`, the "Initiatives" and "New initiative" (`opensDialog`) palette commands, and the phone menu entry in `BottomTabBar.tsx`; verify each entry reaches its page and the palette's "New initiative" dialog gets focus

## 5. Project page

- [x] 5.1 Add an "Initiatives" field to the project page's properties sidebar (linked initiatives with remove buttons + `InitiativePicker` to add) and a chip row in its phone branch, invalidating `initiative.pathFilter()` on change; verify adding from the project page shows the project on the initiative's page and vice versa

## 6. Docs and verification

- [x] 6.1 Add an "Initiatives" section to CLAUDE.md's Architecture (link table, own labels, progress definition, no MCP delete, pointer to the `initiatives` spec) and verify it doesn't duplicate the spec
- [x] 6.2 Run `pnpm typecheck` and `pnpm test` (plus the DB tests with `TEST_DATABASE_URL`) and verify all pass
- [x] 6.3 Drive the app in a browser against a scratch database (env overrides, not real data): create an initiative from the palette, add two projects, check progress against the spec's 50% example, edit labels and team, remove a project, delete the initiative; repeat the core path at 375px and in the Console theme, with no console errors
- [x] 6.4 Run `openspec validate add-initiatives --strict` and verify it passes
