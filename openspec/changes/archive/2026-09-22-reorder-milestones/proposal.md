# Proposal

## Why

Milestones are listed by target date, which is wrong whenever the owner's plan isn't date-driven (undated
milestones, or phases whose dates overlap). Linear lets you order a project's milestones by hand; so should we.

## What Changes

- Schema: `project_milestones.sort_order`. The migration backfills existing milestones in their current
  order (target date, undated last, then creation), so nothing moves on upgrade.
- Service: `listMilestones` orders by `sort_order`; `createMilestone` appends to the end; new
  `reorderMilestones({ projectId, ids })` renumbers the project's whole list in one transaction.
- tRPC `milestone.reorder`; MCP `reorder_milestones`.
- Web: drag handle on each milestone row on the project page (mouse, touch, and keyboard), with an optimistic
  update. The project's issue groups follow the same order.

## Capabilities

### Modified Capabilities

- `project-milestones`: milestone order becomes manual instead of by target date.

## Non-goals

- Dragging issues between milestone groups (use the milestone picker).
- Reordering milestones anywhere but the project page.

## Impact

- **Front doors affected**: web UI and MCP. Connectors unaffected.
- **Schema changes**: yes — one column, one migration with a backfill.
