# Proposal

## Why

Projects are the highest level of planning Task App has, so there is no way to group several projects under
one larger goal (e.g. "Get fit for the marathon" spanning a Trainer project and a gear project) and see how
the goal is going as a whole. Linear solves this with initiatives, and its July 2026 changelog made them
more useful with Proposed and Canceled statuses, priority and labels, and in August with team-led
initiatives. This change adds the same layer above projects.

## What Changes

- New **initiatives**: name, Markdown description, status (`proposed`, `planned`, `active`, `completed`,
  `canceled`; default `planned`), priority (0–4 like issues), target date, an optional owning team, and
  labels.
- An initiative contains any number of projects, and a project can belong to any number of initiatives
  (Linear's model). Adding or removing a project never changes the project itself.
- **Progress** rolls up from the initiative's projects: the share of their non-canceled, non-trashed issues
  that are completed (the same definition projects and milestones already use), counting each issue once.
- **Initiative labels** are their own small, app-wide set (like Linear's), assigned by name and created on
  first use; they are separate from team-scoped issue labels.
- Deleting an initiative leaves its projects alone; deleting a project removes it from its initiatives.
- **Web UI:**
  - an `/initiatives` page grouped by status, with create;
  - an `/initiative/:id` page showing the description, the projects with their progress, and an editable
    properties panel (desktop and phone layouts);
  - a Sidebar "Initiatives" entry, palette commands ("Initiatives", "New initiative") and a phone-menu entry;
  - the project page shows the project's initiatives and can add it to or remove it from one.
- **MCP:** `list_initiatives`, `get_initiative`, `create_initiative`, `update_initiative`,
  `add_project_to_initiative`, `remove_project_from_initiative`. Deleting an initiative is web-only, like
  deleting project updates.
- **Schema changes:** new `initiatives`, `initiative_projects`, `initiative_labels` and
  `initiative_label_links` tables, plus a new `initiative_status` enum. Existing tables are unchanged.
- **Front doors affected:** web UI and MCP. Connectors are not affected (they work on issues only).

## Non-goals

- Sub-initiatives (Linear's nesting). An initiative contains projects, not other initiatives.
- Initiative updates or health, and an initiative activity feed. Project updates already cover progress
  reporting; this can come later.
- Private-team visibility. There is only one user, so the owning team is informational and a list filter.
- Retiring or restoring labels, editing label colors, and label groups.
- Initiatives in the Inbox, the calendar feed, Obsidian sync, or the command palette's issue search.
- A trash for initiatives. Deleting one asks for confirmation, like deleting a project.
- Ordering projects by hand inside an initiative.

## Capabilities

### New Capabilities

- `initiatives`: creating, viewing, editing and deleting initiatives; linking projects to them; initiative
  labels; rolled-up progress; and reaching all of it from the web UI (including the project page) and from
  MCP clients.

### Modified Capabilities

None. The project page gains an initiatives field, but that behavior is specified in `initiatives`; no
requirement in `projects`, `project-milestones` or `command-palette` changes.

## Impact

- **Server:** `db/schema.ts` (+ migration), new `services/initiatives.ts`, shared input schemas in
  `services/schemas.ts`, new `trpc/routers/initiative.ts`, new MCP tools in `mcp-tools.ts`. Progress reuses
  the project progress definition (`services/project-activity.ts`).
- **Web:** new `routes/InitiativeListPage.tsx`, `routes/InitiativeDetailPage.tsx`,
  `components/CreateInitiativeDialog.tsx`, initiative pickers/icons, `lib/meta.ts` statuses, a new nav
  sprite in `lib/pixelArt.ts`, and edits to `App.tsx`, `Layout.tsx`, `BottomTabBar.tsx`,
  `CommandPalette.tsx` and `ProjectDetailPage.tsx`.
- **Docs:** CLAUDE.md gains a short architecture note.
- No new dependencies.
