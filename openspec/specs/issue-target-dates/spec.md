# issue-target-dates Specification

## Purpose

Lets the owner say roughly when they mean to do an issue — next month, this quarter, this year — separately from
its exact due date, and see and use that intent in the issue page, Upcoming, the activity history, Obsidian and MCP.

## Requirements

### Requirement: An issue has an optional fuzzy target date

An issue SHALL have an optional target date: a fuzzy date (see `fuzzy-dates`) at month, quarter, half-year
or year resolution, meaning roughly when the owner intends to do it. Day resolution SHALL be rejected for an
issue's target. The target SHALL be settable on create and changeable or clearable on update, through the web
UI and MCP. Reading an issue SHALL return it. Issues SHALL NOT have a start date.

#### Scenario: Create with a target

- **WHEN** an issue is created with target date `2026-11`
- **THEN** reading the issue returns target `2026-11` at month resolution

#### Scenario: Day resolution rejected

- **WHEN** an issue is created or updated with target date `2026-11-12`
- **THEN** the request is rejected and nothing changes

#### Scenario: Clear the target

- **WHEN** an issue's target date is updated to null
- **THEN** the issue has no target date afterward

#### Scenario: Left out of an update

- **WHEN** an issue is updated with a new title only
- **THEN** its target date is unchanged

### Requirement: The target date is independent of the due date

An issue's target date and due date SHALL be independent: setting, changing or clearing one SHALL NOT change
the other, and an issue MAY have both, even when the due date falls outside the target period. Only the due
date SHALL place an issue on the week board, the Upcoming week and month views, and the calendar feed.

#### Scenario: Both set

- **WHEN** an issue has target `2026-Q4` and its due date is set to 2026-12-15
- **THEN** its target is still `2026-Q4`, and it appears on the week board on 2026-12-15

#### Scenario: Target only

- **WHEN** an open issue has target `2026-11` and no due date
- **THEN** it appears in the week board's Unscheduled column, not on any day, and not in the calendar feed

### Requirement: Target changes appear in the issue's activity

Setting, changing or clearing an issue's target date SHALL be recorded in its activity history like other
fields, with the source of the change, and shown by label (e.g. "changed target from Nov to Q4 2026").
Repeated edits to the target by one source within a few minutes SHALL coalesce as other fields' edits do.

#### Scenario: Change recorded

- **WHEN** the owner changes an issue's target from `2026-11` to `2026-Q4`
- **THEN** the issue's activity shows the change from Nov to Q4 2026, attributed to the owner

### Requirement: The issue page shows and edits the target date

The issue page SHALL show the target date beside the due date, editable with the fuzzy date picker without
the Day tab, on desktop and on phones. The create issue dialog and the phone create sheet SHALL offer it too.

#### Scenario: Set from the issue page

- **WHEN** the owner opens an issue's target date control and picks Half-year, H1 of 2027
- **THEN** the issue's target becomes `2027-H1` and the control reads `H1 2027`

#### Scenario: Set on create

- **WHEN** the owner creates an issue with the target date set to next month
- **THEN** the new issue has that month as its target

### Requirement: Upcoming lists issues by target period

The Upcoming List view SHALL show, after its dated days, open issues that have a target date but no due date,
grouped by target date ordered by the last day of the period; each group SHALL be headed by the period's
label, with "This month", "Next month", "This quarter" and "This year" used when they apply. An open issue
whose target is overdue and that has no due date SHALL appear in the Overdue group. Canceled, completed and
trashed issues SHALL NOT appear.

#### Scenario: Grouped after dated days

- **WHEN** today is 2026-10-03 and there are open issues with no due date targeting `2026-11` and `2027-Q1`
- **THEN** after the dated days the list shows a "Next month" group and then a "Q1 2027" group

#### Scenario: Due date wins

- **WHEN** an open issue has target `2026-11` and due date 2026-10-08
- **THEN** it appears only under 2026-10-08

#### Scenario: Missed target

- **WHEN** today is 2026-12-01 and an open issue with no due date targets `2026-11`
- **THEN** it appears in the Overdue group

### Requirement: The target date syncs with Obsidian

The Obsidian connector SHALL write an issue's target date as a `target` frontmatter property holding the token
(e.g. `target: 2026-Q4`), and SHALL read it back, under the same per-field merge as the other properties. A
`target` value that is not a valid issue target SHALL leave the issue's target unchanged and the note untouched.

#### Scenario: Written to the note

- **WHEN** an issue's target is set to `2026-Q4` in the app
- **THEN** its note's frontmatter has `target: 2026-Q4`

#### Scenario: Edited in the note

- **WHEN** the owner changes `target: 2026-Q4` to `target: 2027` in the note
- **THEN** the issue's target becomes `2027`

#### Scenario: Invalid value in the note

- **WHEN** the note's `target` is set to `soon`
- **THEN** the issue's target is unchanged and the note is not rewritten

### Requirement: The target date is reachable from MCP

The MCP issue tools SHALL accept a target date on create and update (null clears it) and SHALL return the
target token and its resolution when reading or listing issues.

#### Scenario: MCP sets a target

- **WHEN** an MCP client creates an issue with target date `2027-Q1`
- **THEN** the issue's target is `2027-Q1` and the activity attributes it to MCP
