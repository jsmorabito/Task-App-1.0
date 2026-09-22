# Design

## Context

Projects are fully built (`services/projects.ts`, `trpc/routers/project.ts`, `ProjectDetailPage`). Issues point
at a project through `issues.project_id`. There is no notion of phases within a project.

## Decisions

### A milestone belongs to exactly one project; an issue's milestone must be in the issue's project

This is Linear's rule and the only one that keeps the data coherent. Enforced in `updateIssue`/`createIssue`
(the service layer, so tRPC and MCP get it for free):

- Setting `milestoneId` without `projectId` **moves the issue into the milestone's project**. Picking a
  milestone is an unambiguous statement of where the issue belongs, and it's what makes an MCP call like
  `update_issue({ ref, milestoneId })` just work.
- Setting both, where the milestone isn't in that project, is a `BadRequestError`.
- Changing (or clearing) `projectId` without `milestoneId` clears the milestone if it no longer fits.

A DB-level composite FK (`(milestone_id, project_id)` → `(id, project_id)`) would enforce the same thing, but
`ON DELETE SET NULL` on a composite key would null out `project_id` too, which deletes the project assignment
when a milestone is deleted — the opposite of what we want. Service-layer enforcement it is.

### Deleting a milestone keeps its issues in the project

Mirrors `deleteProject`: the FK nulls `milestone_id`, and the service notifies each affected issue inside the
same transaction so LISTEN/NOTIFY subscribers see the change. Deleting a project cascades its milestones; the
issues' `milestone_id` is nulled by the FK and `deleteProject` already notifies those issues.

### Progress is computed, not stored

`listMilestones(projectId)` returns each milestone with `{ total, completed }` counted over the project's
non-canceled issues (canceled issues don't count against progress, as in Linear). One grouped query; no
denormalized counters to keep in sync.

### Order: target date, then creation

No `sortOrder` column. Undated milestones sort last. Good enough until someone wants drag-to-reorder.

### Web

- The project page gets a Milestones section (rows: diamond icon, inline-editable name, progress, target date,
  delete) and its issue list is grouped by milestone with a trailing "No milestone" group — Linear's project
  view. Each milestone group has a "+" that creates an issue in that milestone.
- `MilestonePicker` in `IssuePickers.tsx`, lazily fetched per project like `StatusPicker` fetches per team. It is
  shown on the issue page only when the issue has a project.
- `CreateIssueDialog` shows a milestone picker once a project is chosen, and accepts `defaultMilestoneId`.
  Changing the project clears the chosen milestone.
- Issues embed `milestone`, so a milestone rename/delete invalidates issue queries too (same as projects).
