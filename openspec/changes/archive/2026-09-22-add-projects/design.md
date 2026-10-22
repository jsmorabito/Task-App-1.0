# Design

## Context

See proposal.md - Why. The `projects` table, `project_status` enum, and `issues.projectId` (FK,
`onDelete: 'set null'`, indexed) already exist in `apps/server/src/db/schema.ts`. Only the `issues -> project`
relation direction is defined; `list`/`create` for projects currently live inline in
`trpc/routers/team.ts:36-44`, talking to `db` directly instead of a service, and `create` there ignores
`status`/`targetDate`. `IssueDetailPage.tsx:64-67,168-182` hand-builds a project picker inline. There is no
`users` table anywhere in the schema — this is a single-owner app (see `auth.ts`: one `OWNER_PASSWORD_HASH`,
no user rows).

## Goals / Non-Goals

**Goals:**

- Projects are a first-class entity through every front door (service, tRPC, MCP, web), following the exact
  layering `issues` already uses.
- Reuse existing pieces instead of inventing new ones: `issue.list({ projectId })` for "this project's
  issues" rather than a new query shape; `Picker`/`PickerField` rather than a new picker primitive.

**Non-Goals:**

- A `lead` field. See Decisions below.
- Extracting `IssueListPage`'s row markup into a shared component for reuse on the project detail page. See
  Decisions below.
- A `delete_project` MCP tool (see Decisions — MCP surface below).

## Decisions

**No `lead` field.** Linear's project lead is a user reference. This app has no `users` table (single
owner, `auth.ts` has one password hash, no user rows) — a `lead` column would have nothing meaningful to
reference and a free-text name field would be a stray, unvalidated string that duplicates "the owner" for
no benefit. Skipped entirely; can be added later if the app ever grows a `users` table (multi-user is
already listed as "Not built yet" in CLAUDE.md).

**Add `projects.updatedAt`, not `deletedAt` or soft-delete.** `issues` has `updatedAt`; `projects` doesn't,
which would make "recently changed" impossible to answer later. Deletes stay hard deletes, matching
`deleteIssue` — no soft-delete convention exists anywhere else in this schema, so introducing one just for
projects would be inconsistent. Add the missing `projects -> many(issues)` relation at the same time (only
`issues -> project` exists today); it costs nothing and documents the relationship Drizzle's query API
already exercises via `with: { project: true }` on issues.

**Projects have no human identifier scheme.** Issues get `TSK-12` because they're filed under a team and
teams give them a stable per-team counter. Projects aren't team-scoped, so there's no natural short code to
mint (and Linear itself references projects by uuid/slug, not a counter). `projectRef` in
`services/schemas.ts` is therefore just `z.uuid()` — simpler than `issueRef`, which has to handle both a
uuid and an identifier via `resolveIssueId`.

**`services/projects.ts` mirrors `services/issues.ts`'s shape but stays much smaller**: `listProjects`,
`getProject`, `createProject`, `updateProject`, `deleteProject`. `getProject` returns only the project row
(no nested issue list) — the caller (web or MCP) fetches a project's issues with the existing
`listIssues({ projectId })`, exactly like the "Impact" section's rationale: don't invent a second way to
list issues by project. `deleteProject` is a plain delete; the FK's `onDelete: 'set null'` already clears
`issues.projectId` on the affected rows, so there's nothing to clean up manually (unlike, say, an
`issueLabels` join row).

**MCP surface intentionally omits a delete tool**, matching `mcp-tools.ts` today (there is no
`delete_issue` MCP tool either — only the web UI exposes delete, behind a confirm dialog). `list_projects`,
`get_project`, `create_project`, `update_project` are added; deleting a project is a web-only action.

**Web: `ProjectPicker` goes in `IssuePickers.tsx`, follows `StatusPicker`'s lazy-fetch pattern**, not a
plain `useQuery`, even though today it's only mounted once per `IssueDetailPage` (so an eager fetch would
"work"). Reason: it is exactly the kind of field `StatusPicker` already solved for — a small list, a
`fallback` built from the issue's own denormalized `project` so it's correct before the list loads or if it
fails — and matching the established pattern means it's already correct if a future change (e.g. a
per-row project column on `IssueListPage`) mounts it many times at once. `IssueDetailPage.tsx`'s inline
`projectOptions` block (lines 64-67, 168-182) is deleted in favor of this component.

**Web: the project detail page's issue list is NOT the `IssueListPage` row markup, reused or extracted.**
`IssueListPage`'s rows are wired tightly to `useListNavigation` (j/k selection, scroll-position restoration
keyed by `location.key`, `followUntil`, the picker-focus handling documented in CLAUDE.md) — extracting a
shared row component would mean threading all of that through a second call site for a feature that doesn't
need keyboard nav. The project detail page instead renders a lightweight, read-mostly list (status icon,
identifier, title, due date, each row a plain `<Link>` to the issue) fed by `issue.list({ projectId })`. All
editing still happens on `IssueDetailPage`. `CreateIssueDialog` gains an optional `defaultProjectId` prop
(same pattern as its existing `defaultTeamKey`/`defaultDueDate`) so the project page's "+" pre-fills it.

**Web: project status is a static enum picker, not a new `Picker` variant.** Like `PriorityPicker`,
`project_status` is a small fixed list with no per-team fetch, so it doesn't need `StatusPicker`'s
lazy-fetch machinery. `PROJECT_STATUSES` (label + icon per status) lives next to the existing
`PRIORITIES`/`STATE_TYPE_ORDER` in `lib/meta.ts`. _(Revised after code review: the two call sites —
`CreateProjectDialog`, `ProjectDetailPage` — originally built the `PickerField` options inline rather than
sharing a component; that duplication was flagged in review and extracted into `ProjectStatusPicker` in
`IssuePickers.tsx`, mirroring `PriorityPicker`'s wrapper pattern.)_

**Routing**: `/projects` (list) and `/project/:id` (detail), mirroring `/issue/:ref` (`id` not `ref`,
since projects have no identifier scheme — see above).

## Risks / Trade-offs

- [Risk] `projectRouter`'s existing `create` procedure (currently `{ name, description }` only, silently
  ignoring `status`/`targetDate`) is being replaced with the full schema-backed version. → No real
  mitigation needed: it's pre-release, unreleased-to-users surface (the proposal marks this **BREAKING**
  for completeness, but nothing outside this app calls it yet).
- [Risk] Adding `updatedAt` to `projects` needs a Drizzle migration (`pnpm db:generate`) on top of an
  already-applied schema. → Migrations already auto-run on API boot (`runMigrations()` in `main.ts`); this
  is the same path every other schema change in this app takes, no special handling required.
- [Trade-off] Not reusing `IssueListPage` markup for the project page's issue list means the two lists can
  drift in appearance over time. Accepted: the project page's list is intentionally simpler (no pickers, no
  grouping), and forcing them to share markup would couple an unrelated page to `useListNavigation`'s
  history-keyed state for no behavioral benefit here.

## Migration Plan

Standard for this app: edit `schema.ts`, run `pnpm db:generate` to write the migration, it applies
automatically the next time the API boots (`runMigrations()`, dev or prod). No backfill needed —
`updatedAt` defaults to `now()` for existing rows via `defaultNow()`. No rollback plan beyond the project's
existing convention (migrations aren't currently rolled back in this codebase; the initial migration is
still the only one).
