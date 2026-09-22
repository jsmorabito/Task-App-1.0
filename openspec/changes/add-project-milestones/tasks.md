# Tasks

## 1. Schema

- [x] 1.1 Add `projectMilestones` table, `issues.milestoneId` (+ index), and relations to `apps/server/src/db/schema.ts`.
- [x] 1.2 Run `pnpm db:generate` and check the migration only adds the table, column, FK and index.

## 2. Service layer

- [x] 2.1 Add milestone input schemas to `services/schemas.ts`; add `milestoneId` to issue create/update/list inputs.
- [x] 2.2 Create `services/milestones.ts` (list with progress, get, create, update, delete with notifications).
- [x] 2.3 Enforce the milestone ⊂ project rule in `createIssue`/`updateIssue`; include `milestone` in issue reads.

## 3. tRPC and MCP

- [x] 3.1 Add `trpc/routers/milestone.ts` and register it.
- [x] 3.2 Add `list_milestones`, `create_milestone`, `update_milestone` MCP tools; add milestone to the issue summary.

## 4. Web

- [x] 4.1 `MilestoneIcon` + `MilestonePicker`.
- [x] 4.2 Milestone field on `IssueDetailPage` (only when the issue has a project).
- [x] 4.3 Milestone picker and `defaultMilestoneId` in `CreateIssueDialog`.
- [x] 4.4 Milestones section and milestone-grouped issue list on `ProjectDetailPage`.

## 5. Verification

- [x] 5.1 `pnpm typecheck`.
- [x] 5.2 `pnpm test`.
- [x] 5.3 Exercise the service rules and the UI against a scratch database.
