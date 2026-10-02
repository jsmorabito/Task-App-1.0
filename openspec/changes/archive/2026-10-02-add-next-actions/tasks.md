# Tasks

## 1. Project goal (schema + service)

- [x] 1.1 Add `goal: text('goal')` to `projects` in `apps/server/src/db/schema.ts`, run `pnpm db:generate`, and verify the new migration only adds the nullable column
- [x] 1.2 Add `goal` to `createProjectInput` / `updateProjectInput` in `services/schemas.ts` (trimmed, max 200, no line breaks; nullable on update) and map `''` → `null` in `createProject` / `updateProject`; verify with a `projects.db.test.ts` case (create with goal, clear with whitespace, 201 chars rejected, name-only update keeps goal)
- [x] 1.3 Mention `goal` in the `create_project` / `update_project` MCP tool descriptions (`mcp-tools.ts`) and verify `pnpm typecheck` passes

## 2. Next actions service

- [x] 2.1 Add a pure `nextActionOrder` comparator (`services/next-actions-order.ts`, also what picks the next action) (started first, milestone order nulls last, priority with 0 last, due date nulls last, number) with a `node:test` unit test covering each spec ordering scenario
- [x] 2.2 Implement `listNextActions()` in `services/projects.ts` (started projects ordered by target date nulls last then name; next action picked by the comparator excluding backlog/completed/canceled/trashed; eligible + backlog counts; `doneStateId` = first completed state by position of the issue's team; the issue's current `stateId` for Undo) and verify with a `*.db.test.ts` against a scratch DB covering the spec scenarios (started beats sequence, backlog-only → none, trashed/canceled skipped, paused project not listed, promotion after completing)
- [x] 2.3 Implement `addProjectIssue({ projectId, title })` (team of the project's newest non-trashed issue, else first team; first unstarted state, else first started, else `BadRequestError`; calls `createIssue(…, 'user')`) and verify in the db test that a quick-added issue becomes the next action of a project that had none

## 3. API front doors

- [x] 3.1 Add `nextActions` (query) and `quickAdd` (mutation) to `trpc/routers/project.ts`, with the quick-add input in `services/schemas.ts`; verify `pnpm typecheck`
- [x] 3.2 Add the `list_next_actions` MCP tool in `mcp-tools.ts` (description says how to complete one with `update_issue`) and verify it returns the same data by calling it through `pnpm mcp` or the HTTP `/mcp` endpoint

## 4. Web

- [x] 4.1 Add `ProjectsSwitch` (List / Next actions) to `components/ViewSwitch.tsx`, put it in `ProjectListPage`'s header, add the `/projects/next` route in `App.tsx`, and extend `BottomTabBar`'s Projects match; verify in the browser that the toggle switches views and survives reload
- [x] 4.2 Build `routes/NextActionsPage.tsx`: dense rows (project link, goal `InlineInput` saving via `project.update`, next action with `StatusPicker` / `PriorityPicker` / identifier + title link), "No next action" `Badge` with backlog count, `Loading` and empty states; verify against seeded data in the browser
- [x] 4.3 Add the done button with optimistic cache update, invalidation and an Undo toast restoring the previous `stateId`; verify complete → promotion → Undo in the browser
- [x] 4.4 Add the inline quick-add ("+" under the row, Enter / button submits via `project.quickAdd`, `meta: { errorToast: false }` with inline error); verify a quick-added issue appears as the next action of an empty project
- [x] 4.5 Wire `useListNavigation` (`j`/`k`, Enter opens the next action or the project, `s`/`p` pickers), key the page by `location.key`; verify the keys work and that typing in the goal field doesn't move the selection
- [x] 4.6 Phone layout: done and "+" always visible, ≥16px inputs, rows usable without hover; verify at the mobile preset
- [x] 4.7 Show and edit the goal on the project page (desktop and phone branches of `ProjectDetailPage`); verify an edit there shows up in the Next actions view
- [x] 4.8 Check the view in the Console (monochrome) and Humongous themes: the empty badge and done button stay legible and the done button shows the glove cursor

## 5. Wrap-up

- [x] 5.1 Run `pnpm typecheck` and `pnpm test` and verify both pass
- [x] 5.2 Add a short "Next actions" section to CLAUDE.md (derived ordering, quick-add team/state rule, `doneStateId`, no stored pointer) and verify it doesn't duplicate the spec
- [x] 5.3 Run `openspec validate add-next-actions --strict` and verify it passes
