# issue-relations Specification

## Purpose

Lets the owner relate two issues, like Linear's "Mark as": blocked by, blocking, related to and
duplicate of. Relations show on both issues and in their activity.

## Requirements

### Requirement: Relate two issues

The system SHALL allow marking an issue as **blocked by**, **blocking**, **related to** or
**duplicate of** another issue, from the web UI (the issue's "…" menu "Mark as ›", the issue
right-click menu, and the keys `M then B` / `M then X` / `M then R` / `M then M`) and over MCP. Either
issue MAY be given as a uuid or an identifier (including a former identifier of a moved issue). A
relationship SHALL be the same whichever side set it: "A is blocked by B" and "B is blocking A" are
one relation. Two issues SHALL have at most one relation between them.

#### Scenario: Mark as blocked by

- **WHEN** the owner marks DG-5 as blocked by DG-3
- **THEN** DG-5 lists DG-3 under Blocked by, and DG-3 lists DG-5 under Blocking

#### Scenario: Related is symmetric

- **WHEN** DG-5 is marked as related to DG-7
- **THEN** both issues list each other under Related

#### Scenario: Same relation twice

- **WHEN** a relation that already exists is added again, from either side
- **THEN** nothing changes and no activity is recorded

#### Scenario: Different relation for the same pair

- **WHEN** DG-5 is related to DG-3 and is then marked as blocked by DG-3
- **THEN** the related relation is replaced by the blocking one

#### Scenario: Relate an issue to itself

- **WHEN** an issue is related to itself
- **THEN** the system rejects it and adds nothing

#### Scenario: Issue in the trash

- **WHEN** either issue is in the trash
- **THEN** the system rejects the relation as not found

### Requirement: Remove a relation

The system SHALL allow removing a relation from either issue, from the issue page's relation
sections and over MCP. A relation of an issue in the trash SHALL NOT be removable; it is kept.

#### Scenario: Remove from the other side

- **WHEN** DG-5 is blocked by DG-3 and the owner removes DG-5 from DG-3's Blocking section
- **THEN** neither issue lists the other any more

### Requirement: Duplicates are canceled

Marking an issue as a duplicate of another SHALL move it to the first canceled status of its own
team when it is not already completed or canceled. That status change SHALL be recorded in its
activity like any other. Removing the duplicate relation SHALL NOT change the status back.

#### Scenario: Mark an open issue as duplicate

- **WHEN** an issue in Todo is marked as a duplicate of another
- **THEN** it becomes Canceled, and Duplicate of shows the original

#### Scenario: Mark a done issue as duplicate

- **WHEN** a completed issue is marked as a duplicate
- **THEN** its status is unchanged

### Requirement: Relations on the issue

Reading an issue (web and MCP `get_issue`) SHALL return its relations grouped as blocked by,
blocking, related, duplicate of, and duplicates (issues marked as duplicates of this one). Each
entry SHALL show the other issue's identifier, title and status. Relations to an issue in the trash
SHALL be hidden while it is there and SHALL show again when it is restored. Purging either issue
SHALL delete the relation.

#### Scenario: Blocker trashed and restored

- **WHEN** DG-3 (blocking DG-5) is moved to the trash and later restored
- **THEN** DG-5's Blocked by is empty while DG-3 is in the trash, and lists DG-3 again after the
  restore

#### Scenario: Blocker moved to another team

- **WHEN** DG-3 is moved to team ENG and becomes ENG-40
- **THEN** DG-5 lists ENG-40 under Blocked by

### Requirement: Relations in the activity

Adding a relation SHALL record an entry in both issues' activity, each read from that issue's side
(for example, "marked as blocked by DG-3" on DG-5 and "marked as blocking DG-5" on DG-3), with who
did it (`user` or `mcp`). Removing a relation SHALL record "removed …" on both. Removing a relation
that the same source added within the last 5 minutes SHALL erase those entries instead. Because they
are activity, relation changes made over MCP SHALL bring the issues into the inbox.

#### Scenario: Claude marks a blocker

- **WHEN** a relation is added over MCP
- **THEN** both issues' activity says Claude added it, and both show up in the inbox

#### Scenario: Undo right away

- **WHEN** the owner removes a relation they added a minute ago
- **THEN** neither issue keeps the relation or an activity entry for it
