# Design

## Context

Projects (`projects` table, `services/projects.ts`) have no team and no parent. Issue labels (`labels`) are
team-scoped: `teamId` is NOT NULL and names resolve up the team tree through `labelIdsFor()` in
`services/labels.ts`. Project and milestone progress share one definition: completed issues among the
project's non-canceled, non-trashed issues, turned into a percentage by `progressPercent()`
(`services/project-activity-feed.ts`). Project pages already follow a list page grouped by status + detail
page with a properties sidebar and a phone branch, and projects already have MCP tools. See proposal.md for
motivation and specs/initiatives/spec.md for the behavior.

## Goals / Non-Goals

**Goals:**

- Initiatives built exactly like projects are: one service module, shared zod inputs for tRPC and MCP, thin
  routers and tool handlers.
- Progress computed in SQL in one grouped query per page, not one query per initiative or project.
- Reuse existing UI pieces (`Picker`/`PickerField`, `PriorityPicker`, status icon shapes, `Field`, the phone
  modal and chips) rather than new variants.

**Non-Goals:**

- Refactoring `CreateIssueDialog`'s inline team picker into the new shared `TeamPicker`. That can follow.
- Any change to how issue labels or project progress work.

## Decisions

### Many-to-many link table

`initiative_projects (initiative_id, project_id, created_at)`, composite primary key, both foreign keys
`ON DELETE CASCADE`. That gives the spec's delete rules for free (deleting either side drops the link only)
and makes "add twice" an `ON CONFLICT DO NOTHING`.

_Alternative:_ `projects.initiative_id` (one initiative per project). Simpler queries, but Linear allows a
project in several initiatives, and a personal project often serves two goals (a "Home gym" project under
both "Fitness" and "Home"). Moving to many-to-many later would need a data migration, so start there.

### Own label tables for initiatives

`initiative_labels (id, name, color)` with a unique index on `lower(name)`, and
`initiative_label_links (initiative_id, label_id)` with a composite key, both cascading. Assigning labels by
name inserts missing ones with `ON CONFLICT DO NOTHING` and then selects by `lower(name)`, so two concurrent
writers can't create a duplicate. `color` gets the same default as issue labels; there is no UI to change it.

_Alternative:_ reuse `labels`. Its `teamId` is NOT NULL and its resolution walks the team tree, which means
nothing for an initiative without a team. Making `teamId` nullable would touch every issue-label path and the
sub-teams label rules. Linear also keeps initiative labels separate.

### A new status enum

`initiative_status` = `proposed | planned | active | completed | canceled`, Linear's initiative names.
`project_status` differs (`started`, `paused`, no `proposed`), so it can't be reused. Priority is a plain
`integer` 0–4 validated in zod, like `issues.priority`.

### Owning team

`initiatives.team_id` nullable, `ON DELETE SET NULL`: deleting a team leaves its initiatives unowned rather
than deleting them. The list filter resolves the team with `teamSubtreeIds()` so a parent team sees its
sub-teams' initiatives, as issue lists do. Create and update check the team and the projects exist first and
throw `NotFoundError`, instead of surfacing a foreign-key violation as a 500 (the same reason `createTeam`
checks keys itself).

### Progress in one grouped query

A helper `initiativeProgress(ex, initiativeIds)` returns `{ total, completed, percent }` per initiative:
`initiative_projects` joined to `issues` (on `project_id`, `deleted_at IS NULL`) and `workflow_states` (type
not `canceled`), grouped by `initiative_id`, with `progressPercent()` for the rounding. An issue has one
project and a link row is unique per (initiative, project), so each issue is counted once per initiative
without `DISTINCT`. The detail view runs the same shape grouped by `project_id` for per-project progress. The
list page therefore costs two queries whatever the number of initiatives.

_Alternative:_ calling `projectProgress()` per project and summing. That is N queries, and averaging
percentages would weigh a 2-issue project like a 200-issue one.

### API shape

- Service `services/initiatives.ts`: `listInitiatives({ status?, teamId?, teamKey?, projectId? })`,
  `getInitiative(id)`, `createInitiative(input)`, `updateInitiative(id, patch)`, `deleteInitiative(id)`,
  `addProjectToInitiative(initiativeId, projectId)`, `removeProjectFromInitiative(...)`,
  `listInitiativeLabels()`.
- `projectId` in the list filter is what the project page uses to show a project's initiatives, so
  `project.get` doesn't change shape.
- tRPC `initiative.*` mirrors the service. MCP gets the six tools named in the proposal, with inputs from the
  shared zod schemas and ids as uuids (initiatives have no identifier, like projects).
- `createInitiative` takes optional `projectIds` and `labels` and writes everything in one transaction.

### Web

- Routes `/initiatives` (`InitiativeListPage`, grouped `active → planned → proposed → completed → canceled`,
  sorted by target date then name) and `/initiative/:id` (`InitiativeDetailPage`, one page, no tabs).
- Status icons reuse the issue state shapes so they stay distinct in the Console theme and get pixel sprites
  for free: proposed = backlog (dashed), planned = unstarted, active = started, completed, canceled.
  `InitiativeStatusIcon` in `Icons.tsx` maps and delegates to `StatusIcon`; `INITIATIVE_STATUSES` goes in
  `lib/meta.ts`.
- Pickers: `InitiativeStatusPicker` (like `ProjectStatusPicker`), the existing `PriorityPicker`, a new
  `TeamPicker` (options indented by depth, plus "No team"), and two "add" pickers, `AddProjectPicker` and
  `AddInitiativePicker`: a trigger of the caller's choosing ("Add project", "Add to initiative") over a list that
  excludes what is already linked. Labels use the issue page's pattern: badges with a remove button and an
  "Add label…" input on desktop (`LabelsField`); on phones `LabelsChip`, moved from `IssuePhoneView.tsx` into
  `components/Labels.tsx` so both pages use it.
- Project list inside the initiative page: rows with `ProjectStatusIcon`, name link, `MilestoneIcon`-style
  progress, target date and a remove button; an "Add project" `ProjectPicker` excluding linked projects.
- Navigation: a sidebar entry under Projects with a new 7×7 `initiatives` sprite in `NAV` (lucide `Target`
  for the vector icon), palette entries "Initiatives" and "New initiative" (the latter with `opensDialog`),
  and a phone-menu entry in `BottomTabBar`.
- Project page: an "Initiatives" `Field` in the properties sidebar (links + remove) with the picker below; on
  phones a chip row in the properties panel.
- Deleting an initiative uses `confirm()` and navigates to `/initiatives`, like deleting a project.

## Risks / Trade-offs

- [Two sets of labels named alike may confuse] → The initiative page's picker only lists initiative labels,
  and the proposal records it as Linear's model.
- [A project in several initiatives counts in each one's progress] → This is intended: each initiative
  answers "how is this goal going". The spec states it per initiative.
- [Progress query on a large issue table] → It is indexed by `issues.project_id` (`issues_project_idx`) and
  bounded by one user's data; no caching needed.
- [`TeamPicker` duplicates CreateIssueDialog's inline one for now] → Noted as a follow-up; the new one is the
  one to keep.

## Migration Plan

One additive migration (`pnpm db:generate`): the enum and four tables, nothing altered. It runs on API boot.
Rollback is dropping the four tables and the enum; no other table references them.
