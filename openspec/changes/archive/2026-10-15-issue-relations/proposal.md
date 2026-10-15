# Proposal

## Why

There is no way to say that one issue is blocked by another, or that two issues are related or
duplicates, as you can in Linear. The data model has had an `issue_relations` table
(`blocks` / `duplicate` / `related`) from the start, but no service, API, MCP tool or UI uses it. The
owner now needs it for real work (e.g. "DG-5 is blocked by DG-3").

## What Changes

- New service `services/relations.ts`: add / remove a relation between two issues. The issues can be
  given by identifier (`TSK-12`) or uuid. There are four directions: **blocked by**, **blocking**,
  **related to** and **duplicate of**.
  - "A is blocked by B" is stored as B's `blocks` row, so there is one row per relationship whichever
    side it was set from.
  - A pair of issues has at most one relation, so adding a new one replaces the old one. An issue
    can't be related to itself.
- Adding or removing a relation is recorded in **both** issues' activity, as "marked as blocked by
  DG-3" on one and "marked as blocking DG-5" on the other, with its source (`user`, `mcp`).
  - Undoing your own add within 5 minutes erases that entry instead of recording a removal, like links.
  - Because the activity records it, Claude's changes reach the inbox.
- Marking an issue as a **duplicate of** another also moves it to its team's first canceled status
  if it is still open, like Linear.
- `getIssue` returns `relations` grouped as `blockedBy`, `blocking`, `related`, `duplicateOf` and
  `duplicates`. Each entry carries the other issue's id, identifier, title and status. Relations to a
  trashed issue are hidden, but kept so a restore brings them back.
- **Web:**
  - A "Mark as ›" submenu in the issue page's "…" menu and the issue right-click menu, with Blocked
    by…, Blocking…, Related to… and Duplicate of…. Each opens an issue search dialog.
  - Linear's keys: `M then B`, `M then X`, `M then R` and `M then M`. On the issue page they act on
    the open issue; in lists and boards, on the selected row.
  - The issue page's properties column gets Blocked by / Blocking / Related / Duplicate of sections
    (the row links to the issue; hovering shows remove). The phone view gets the same sections and
    the menu entries.
  - Activity rows render relation changes.
- **MCP:** `add_relation` / `remove_relation` tools, and `get_issue` includes `relations`.
- **Shortcuts sheet / `docs/linear-shortcuts.md`:** the four keys move from Later to Bound.

Front doors affected: web UI and MCP. Connectors are not affected; Obsidian does not sync relations.
**Schema:** no new table. The existing `issue_relations` gets indexes on both issue columns, and
`createdAt` / `source` columns for display and history. That is a small migration.

## Non-goals

- Parent / sub-issue editing ("Parent of…", "Sub-issue of…" in Linear's menu). `parentId` already
  exists; its picker is separate work.
- A "blocked" indicator on list rows and board cards, and filtering by relation.
- Command palette entries for relations.
- Syncing relations to Obsidian frontmatter.
- Detecting longer blocking cycles (A→B→C→A). Only the self case and the same pair are prevented.
- Automatically unblocking or notifying when a blocker completes.

## Capabilities

### New Capabilities

- `issue-relations`: blocked-by / blocking / related / duplicate relations between issues. Covers
  adding, removing and replacing them, how they appear on the issue, in its activity and in the inbox,
  the duplicate auto-cancel, trash behavior, and the MCP tools.

### Modified Capabilities

None.

## Impact

- **Server:**
  - `db/schema.ts` and a new migration for `issue_relations` (`created_at`, `source`, indexes).
  - New `services/relations.ts`; `services/history.ts` gets a `recordRelation` helper.
  - `services/issues.ts` (`getIssue`), `services/schemas.ts`, a tRPC `relation` router, and
    `mcp-tools.ts`.
- **Web:**
  - New `components/IssueRelations.tsx` (sidebar sections and the issue search dialog).
  - Changes to `routes/IssueDetailPage.tsx`, `routes/IssuePhoneView.tsx`,
    `components/IssueContextMenu.tsx`, `components/IssueActivity.tsx`, `lib/shortcuts.ts` and
    `lib/useIssueShortcuts.ts`.
- **Docs:** `CLAUDE.md` (a Relations section; remove "relations UI" from Not built yet) and
  `docs/linear-shortcuts.md`.
