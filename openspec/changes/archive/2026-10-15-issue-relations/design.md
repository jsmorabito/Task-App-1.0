# Design

## Context

- `issue_relations` (`db/schema.ts`) already exists: `issue_id`, `related_issue_id`, `type` (`blocks` |
  `duplicate` | `related`), unique on the triple, both FKs `ON DELETE CASCADE`. No code reads or writes it.
- Links (`services/issue-resources.ts`) are the closest precedent. They have a service with
  add/remove, `recordLink()` in `services/history.ts` (a dedicated history field, with undo-within-5-min
  erasure), `getIssue` returning them, MCP tools, and a web component on the issue page.
- History rows are per issue (`issue_history.issue_id`). The inbox derives from history by `source`,
  so writing history rows is enough to reach it.
- `resolveIssueId()` handles uuids, identifiers, former identifiers and the trash check.
- Issue-wide shortcuts live in `lib/useIssueShortcuts.ts`, which both the issue page and list/board
  selections call. Sequences like `g i` already work through `useShortcut`, and no bare `m` binding exists.

## Goals / Non-Goals

**Goals:** one row per relationship; the history readable from either side; reuse the link and
history patterns rather than invent new ones; no migration that rewrites data (the table is empty).

**Non-Goals:** a generic graph API; relation types beyond Linear's four; list-row indicators (see
proposal).

## Decisions

### Storage: canonical direction, one row per pair

| User says (on A)  | Row stored                                      |
| ----------------- | ----------------------------------------------- |
| A blocked by B    | `(B, A, blocks)`                                |
| A blocking B      | `(A, B, blocks)`                                |
| A duplicate of B  | `(A, B, duplicate)`                             |
| A related to B    | `(min(A,B), max(A,B), related)` (uuid order)    |

"At most one relation per pair" is enforced in the service. Inside the transaction it takes
`pg_advisory_xact_lock` on the pair (hash of the sorted ids), then deletes any row for the pair in
either order, then inserts. That replaces the old relation and records its removal.
- *Alternative:* a unique index on `(least(a,b), greatest(a,b))`. Postgres supports it, but Drizzle
  expresses it awkwardly and it still needs the replace logic. The lock plus the service check is
  enough for a single user.
- *Alternative:* store both directions (two rows). Rejected: it doubles writes and can drift.

### Service API (`services/relations.ts`)

```ts
type RelationKind = 'blockedBy' | 'blocking' | 'related' | 'duplicateOf';
addRelation({ ref, kind, otherRef }, source = 'user')
removeRelation({ ref, otherRef }, source = 'user')
listRelations(ex, issueId)  // used by getIssue
```

- `kind` is from the caller's side and maps to the canonical row as in the table above.
- Removal is by pair, not by row id. The UI and Claude both think in issues, and there is only one
  relation per pair. A missing relation is a no-op.
- Both refs resolve through `resolveIssueRef`, so a trashed issue is not found.
- `issueRelations` gains `createdAt` and `source`. They aren't strictly needed for history, but they
  are cheap and useful for display order.

### History: a `relation` field on both issues

`recordRelation(ex, issueId, { from, to }, source)` is a sibling of `recordLink`. The snapshot is
`{ kind, identifier, title, issueId }`, where `kind` is from *this* issue's point of view
(`blockedBy` on A, `blocking` on B). Each add writes two rows, one per issue, and so does each
removal. Erasure applies the `recordLink` rule per issue: when the newest row is a `relation` add by
the same source for the same other `issueId` within 5 minutes, delete it rather than record a
removal. A replace (related → blocked by) records a removal of the old relation and an add of the
new one. If the removal is erased, only the add remains, which reads correctly.

`identifier` is a display snapshot, like status names. The live identifier comes from `getIssue`.

### Duplicate → canceled

This happens inside the same transaction. Take `snapshotIssue(A)` and pick A's team's first
`canceled` state by `position`. If A's current state type is not `completed`/`canceled`, update
`stateId`, then `recordChanges()` and `notifyIssue`. To keep `updateIssue` as the single path,
factor its transaction body into `updateIssueTx(ex, …)` (like `createIssueTx`), if that refactor is
small. Otherwise write the state directly with snapshot + `recordChanges` + `notifyIssue`, which is
the same guarantee `placeIssues` uses.

### Reading: `getIssue().relations`

One query joins `issue_relations` with the other issue (team and state) where either side is A and
the other is not trashed. Grouping and orientation into `{ blockedBy, blocking, related,
duplicateOf, duplicates }` is a pure function (`relations-group.ts`, unit-tested). Entries are
`{ id, identifier, title, state: { name, type } }`, sorted by `createdAt`. `getIssue` is the only
reader, so the MCP `get_issue` gets it for free.

### Events

`notifyIssue(upsert)` fires for both issues in the transaction, so other processes (web polling,
connectors) see the change. Obsidian ignores relations, and its idempotent render keeps the
re-render a no-op.

### tRPC and MCP

- tRPC: a `relation` router with `add` and `remove`, both `procedure` (session). Inputs are zod
  schemas in `services/schemas.ts` (`addRelationInput`, `removeRelationInput`), shared with MCP.
- MCP: `add_relation` (`ref`, `kind`, `otherRef`) and `remove_relation` (`ref`, `otherRef`). Their
  descriptions explain the direction ("kind is from `ref`'s point of view: blockedBy means `ref`
  can't proceed until `otherRef` is done").

### Web

- `components/IssueRelations.tsx`:
  - `RelationSections` for the properties column. It shows one block per non-empty group (status
    icon, identifier, title link, hover × to remove). Phones get the same block, with the × always
    visible.
  - `RelationDialog` is a `Dialog` + `Command` search over `issue.list({ limit: 500 })` with the
    palette's `rank`-style matching. It excludes the issue itself and offers a "Go to TSK-812"-style
    fallback for an exact identifier outside the window. Its title is "Mark DG-5 as blocked by…".
  - It is opened from the menus via `onCloseAutoFocus`, the same pattern as Add link and Move to team.
- `IssueContextMenu` gets a `ContextMenuSub` "Mark as" with the four items, opening the dialog.
  `IssueDetailPage`'s "…" menu and `IssuePhoneView`'s menu get a "Mark as" `DropdownMenuSub`.
- `SHORTCUTS.markBlockedBy` (`m b`), `markBlocking` (`m x`), `markRelated` (`m r`) and `markDuplicate`
  (`m m`) go in the Issues group and are bound in `useIssueShortcuts` so they work on the page and on
  selected rows. `m` is not used by `useListNavigation`.
- `IssueActivity` gains a `relation` case: "marked as blocked by **DG-3** · title" or "removed the
  blocked-by relation to DG-3", with an icon per kind.
- After add/remove, invalidate `issue.get` for both refs (or all `issue.get`), plus `inbox.*`.

## Risks / Trade-offs

- [The direction of `kind` confuses Claude] → Name it from `ref`'s side, document it in the tool
  description, and return the resulting `relations` of `ref` so Claude can check.
- [Two history rows per action double the inbox noise] → That matches Linear: both issues did
  change. Erasing an undo cleans both.
- [Duplicate auto-cancel surprises] → It only applies to open issues, it shows in the activity, and
  it matches Linear. Removing the relation doesn't reopen, also like Linear.
- [`issue.list` window (500) limits the search] → Same as the palette; the identifier fallback covers
  older issues.

## Migration Plan

`pnpm db:generate` adds `created_at` (default now) and `source` (default `'user'`) to
`issue_relations`, plus indexes on `issue_id` and `related_issue_id`. The table is empty, so the
migration is trivial and runs on boot. Rollback: drop the columns. No data depends on them.
