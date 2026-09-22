# Proposal

## Why

Projects group issues, but a project of any size has phases ("Design done", "Beta", "Launch") that the owner
wants to track separately. Linear models these as project milestones: named checkpoints inside a project, each
with an optional target date and its own progress, to which the project's issues are assigned. Task App has no
equivalent, so a project's issue list is one flat pile with a single target date.

## What Changes

- Schema: a new `project_milestones` table (belongs to a project, cascade-deleted with it) and a nullable
  `issues.milestone_id` (`ON DELETE SET NULL`). New Drizzle migration.
- Service: `services/milestones.ts` — list (with per-milestone issue progress), get, create, update, delete.
  `createIssue`/`updateIssue` accept `milestoneId` and enforce that an issue's milestone belongs to its project.
- tRPC: `milestone` router (`list`, `create`, `update`, `delete`); `issue.create`/`issue.update` accept
  `milestoneId`; `issue.list` accepts a `milestoneId` filter and returns each issue's milestone.
- MCP: `list_milestones`, `create_milestone`, `update_milestone`; issue tools accept `milestoneId` and the
  compact issue summary includes the milestone name.
- Web: a Milestones section on the project page (add, rename, target date, delete, progress), the project's
  issues grouped by milestone, a milestone picker on the issue page and in the create-issue dialog.

## Capabilities

### New Capabilities

- `project-milestones`: creating, listing, updating and deleting a project's milestones, assigning issues to
  them, and their progress.

### Modified Capabilities

(none — the `projects` requirements still hold as written; milestone rules are additive)

## Non-goals

- Manual drag-to-reorder of milestones — they are ordered by target date (undated last), then creation.
- Milestones outside a project, or shared across projects.
- A `delete_milestone` MCP tool (same stance as projects: destructive, web-only for now).
- Obsidian sync of milestones — the note frontmatter doesn't carry project either.
- Keyboard shortcuts / a milestone column on the main issue list.

## Impact

- **Front doors affected**: web UI and MCP. Connectors are unaffected (`upsertFromExternal` never sets a
  project or milestone).
- **Schema changes**: yes — new table, new column, new migration.
