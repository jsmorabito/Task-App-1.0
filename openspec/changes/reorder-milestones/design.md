# Design

## Decisions

### Whole-list renumbering, like the week board

`reorderMilestones` takes the project's full ordered id list and writes `sort_order` 1..n, skipping rows already
in place — the same shape as `placeIssues`. The list must be exactly the project's milestones (no missing,
extra, foreign, or duplicate ids), otherwise it's a `BadRequestError`: a partial list has no well-defined meaning,
and a stale client (a milestone added elsewhere since it loaded) should fail loudly and refetch rather than
guess.

### Backfill in the migration

The generated migration adds the column with default 0; a hand-added `UPDATE … row_number()` then numbers each
project's milestones in the previous display order, so the upgrade is invisible.

### New milestones go last

`createMilestone` inserts with `max(sort_order) + 1` for the project. Two concurrent creates can tie; ties
break on `created_at`, and the next reorder renumbers them.

### Web: `@dnd-kit/sortable`

The week board hand-rolls drop positions because it has columns and a custom overlay. A single vertical list is
exactly what `@dnd-kit/sortable` is for, and it brings keyboard reordering (Space to lift, arrows, Space to
drop, Esc to cancel). Dragging is from a grip handle, so the inline name field and date input stay usable; the
handle is `touch-none` so touch drags don't scroll. Motion is locked to the vertical axis. Screen-reader
announcements use milestone names, not uuids.

The drop writes the new order into the `milestone.list` cache immediately (the issue groups read the same
query, so they move too). Quick successive drops are sent strictly one after another (a promise chain in the
mutation function — not TanStack's `scope`, whose queued mutations only resume while the window has focus), and
only the last one to settle rolls back (to the order before the burst) or refetches, so an earlier drop's
settlement can't flash an intermediate order or undo a later drop.
