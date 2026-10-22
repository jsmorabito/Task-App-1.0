# Tasks

## 1. Schema

- [x] 1.1 In `db/schema.ts`, add `createdAt` and `source` (text, default `'user'`) to `issueRelations`, plus an index on `related_issue_id` (the unique constraint already leads with `issue_id`). Verify `pnpm typecheck` passes.
- [x] 1.2 Run `pnpm db:generate`, check that the migration only adds the two columns and the indexes, and verify the API boots and applies it.

## 2. Service

- [x] 2.1 Add the pure `services/relations-group.ts` (canonical row ⇄ caller-side kind mapping; grouping rows into `blockedBy` / `blocking` / `related` / `duplicateOf` / `duplicates` for one issue) with `relations-group.test.ts`, and verify `pnpm test` passes.
- [x] 2.2 Add `recordRelation()` to `services/history.ts` (a `relation` field with `{ kind, identifier, title, issueId }` snapshots and the same-source-within-5-minutes erasure), with its `RelationSnapshot` type in `history-diff.ts`. Verify by typecheck and the db test in 2.5.
- [x] 2.3 Implement `services/relations.ts`:
  - `addRelation`: resolve both refs, refuse self, take the pair advisory lock, replace any existing pair row, insert the canonical row, write history on both issues, `notifyIssue` both.
  - `removeRelation`: same, for a removal.
  - `listRelations`: hides trashed issues.

  Add `addRelationInput` / `removeRelationInput` to `services/schemas.ts`. Verify with the db test in 2.5.

- [x] 2.4 Mark as duplicate: in the same transaction, move an open issue to its team's first canceled status, through snapshot + `recordChanges` + `notifyIssue` (factor out `updateIssueTx` if it is small). Verify with the db test in 2.5.
- [x] 2.5 Write `relations.db.test.ts` (skipped without `TEST_DATABASE_URL`) and verify it passes against a scratch DB. Cover:
  - blocked by is visible from both sides
  - the same relation twice is a no-op
  - replacing a relation
  - self is rejected
  - a trashed issue is hidden then restored
  - a team move shows the new identifier
  - duplicate cancels an open issue and leaves a done one alone
  - history on both issues, and erasure on a quick undo
- [x] 2.6 Add `relations` to `getIssue()` in `services/issues.ts`, and verify the `get_issue` / `issue.get` output includes the groups.

## 3. API front doors

- [x] 3.1 Add tRPC `issue.addRelation` / `issue.removeRelation` (session `procedure`, next to `addLink`/`removeLink` rather than a separate router). Verify with typecheck and a call from the web in 4.x.
- [x] 3.2 Add MCP tools `add_relation` and `remove_relation` to `mcp-tools.ts`, with direction-explaining descriptions and `ref`'s resulting relations as the return value. Verify by running `pnpm mcp` and calling `tools/list` and `add_relation` against a scratch DB.

## 4. Web

- [x] 4.1 Create `components/IssueRelations.tsx`:
  - `RelationSections`: properties-column blocks with a status icon, an identifier/title link and a remove ×.
  - `RelationDialog`: issue search, excludes self, identifier fallback.

  Verify in the browser that adding and removing work on the desktop issue page.

- [x] 4.2 Add a "Mark as ›" submenu to the issue page's "…" menu (`IssueDetailPage`) and to `IssueContextMenu`, opening `RelationDialog` from `onCloseAutoFocus`. Verify from both menus in the browser.
- [x] 4.3 Add `SHORTCUTS.markBlockedBy` / `markBlocking` / `markRelated` / `markDuplicate` (`m b`, `m x`, `m r`, `m m`) to the Issues group, and bind them in `useIssueShortcuts`. Verify the keys on the issue page and on a selected list row, and that they appear in the `?` sheet.
- [x] 4.4 Add a `relation` case to `IssueActivity` (text plus an icon per kind). Verify that both issues' timelines read correctly after an add and a remove.
- [x] 4.5 Phone: add the relation sections and the "Mark as" entries to `IssuePhoneView`. Verify at the mobile viewport.
- [x] 4.6 Invalidate `issue.get` and `inbox.*` after relation mutations, and verify that the other issue's page reflects the change without a reload.

## 5. Docs and checks

- [x] 5.1 Update `CLAUDE.md` (a Relations section; remove "relations UI" from Not built yet) and `docs/linear-shortcuts.md` (the four keys become Bound). Verify by reading the diff.
- [x] 5.2 Run `pnpm typecheck` and `pnpm test`, and verify both pass.
- [x] 5.3 End to end in the browser: mark DG-5 as blocked by another issue, see both sides and both activities, remove it, then mark a duplicate and see it canceled. Take a screenshot as proof.
