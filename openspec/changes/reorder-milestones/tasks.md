# Tasks

## 1. Schema

- [x] 1.1 Add `projectMilestones.sortOrder` to `apps/server/src/db/schema.ts`.
- [x] 1.2 `pnpm db:generate` (`0003_milestone_sort_order.sql`) and hand-add the backfill `UPDATE` in the previous display order.

## 2. Service, tRPC, MCP

- [x] 2.1 `reorderMilestonesInput` in `services/schemas.ts`.
- [x] 2.2 `listMilestones` orders by `sortOrder`; `createMilestone` appends; `reorderMilestones` validates the full list and renumbers in one transaction.
- [x] 2.3 `milestone.reorder` tRPC procedure; `reorder_milestones` MCP tool; update the list/create tool descriptions.

## 3. Web

- [x] 3.1 Add `@dnd-kit/sortable` and `@dnd-kit/utilities`.
- [x] 3.2 Sortable `MilestoneRow` with a grip handle (mouse, touch, keyboard), vertical-only, name-based announcements.
- [x] 3.3 Optimistic cache update; drops sent in order, last-settled rollback (to the pre-burst order) and refetch; show the reason when a drop is rejected, cleared on the next drag.

## 4. Verification

- [x] 4.1 `pnpm typecheck`.
- [x] 4.2 `pnpm test`.
- [x] 4.3 Scratch DB: backfill order, append, reorder, rejections (missing/duplicate/foreign); browser: mouse drag, keyboard drag both ways, stale-list rejection + rollback + refetch; MCP `reorder_milestones`.
