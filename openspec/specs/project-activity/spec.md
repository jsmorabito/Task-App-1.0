# project-activity Specification

## Purpose

Lets the owner (and Claude over MCP) record how a project is going: free-form comments and periodic project
updates with a health call and a progress snapshot, shown as one newest-first feed on the project page.

## Requirements

### Requirement: Comment on a project

The system SHALL allow adding a comment to a project. A comment has a non-blank body and records who wrote
it (`user` for the owner in the web UI, `mcp` for Claude, like issue comments) and when.

#### Scenario: Add a comment

- **WHEN** a comment with a body is added to an existing project
- **THEN** it is stored with the current time and its author, and appears in the project's feed

#### Scenario: Blank comment

- **WHEN** a comment with an empty or whitespace-only body is added
- **THEN** the system rejects it and stores nothing

#### Scenario: Unknown project

- **WHEN** a comment is added to a project id that does not exist
- **THEN** the system reports the project as not found and stores nothing

### Requirement: Post a project update

The system SHALL allow posting a project update with a health (`on_track`, `at_risk`, or `off_track`) and a
body. The body MAY be empty for an update, since the health and progress alone are a valid update. The
system SHALL record who posted it and when.

#### Scenario: Post an update

- **WHEN** an update with health "at_risk" and a body is posted to a project
- **THEN** it is stored with that health, body, author and the current time, and appears in the feed

#### Scenario: Update without a body

- **WHEN** an update with a health and no body is posted
- **THEN** the system stores it

#### Scenario: Invalid health

- **WHEN** an update is posted with a health that is not one of the three values
- **THEN** the system rejects it and stores nothing

### Requirement: Updates snapshot the project's progress

The system SHALL record, on each update, the project's **progress** at post time: the percentage
(rounded to a whole number) of the project's non-canceled issues that are in a completed state; a project
with no such issues has 0%. The system SHALL also record the previous update's progress and posting time
on the new update, so the delta stays the same if the previous update is later deleted. The first update of a
project has no previous progress.

#### Scenario: First update

- **WHEN** an update is posted to a project that has no earlier update, and 5 of its 10 non-canceled issues
  are completed
- **THEN** the update records progress 50% and no previous progress

#### Scenario: Later update

- **WHEN** an update is posted after an earlier update that recorded 47% on Sep 14, and the project is now
  62% complete
- **THEN** the new update records progress 62%, previous progress 47%, and previous date Sep 14

#### Scenario: Canceled issues do not count

- **WHEN** a project has 4 completed, 4 open and 2 canceled issues
- **THEN** its progress is 50%

#### Scenario: Deleting the earlier update

- **WHEN** an earlier update is deleted after a later one was posted
- **THEN** the later update still reports the same previous progress and date it recorded

### Requirement: The project's activity feed

The system SHALL list a project's comments and updates together, newest first. The feed SHALL be limited to
the most recent 200 entries.

#### Scenario: Mixed feed

- **WHEN** a project has a comment posted Sep 10, an update posted Sep 14 and a comment posted Sep 15
- **THEN** the feed lists the Sep 15 comment, the Sep 14 update, then the Sep 10 comment

#### Scenario: Empty feed

- **WHEN** a project has no comments or updates
- **THEN** the feed is empty

#### Scenario: Other projects are excluded

- **WHEN** two projects each have comments
- **THEN** each project's feed contains only its own

### Requirement: Composer context

The system SHALL provide, for a project, the values the update composer previews: the project's current
progress, and the progress and posting time of its most recent update (none if there is none).

#### Scenario: Preview values

- **WHEN** a project's latest update recorded 62% on Sep 14 and the project is now at 50%
- **THEN** the composer context is current progress 50% and last update 62% on Sep 14

### Requirement: Delete a comment or an update

The system SHALL allow deleting a single comment or a single update. Deleting one SHALL NOT affect any
other entry.

#### Scenario: Delete a comment

- **WHEN** a comment is deleted
- **THEN** it no longer appears in the feed and the other entries are unchanged

#### Scenario: Delete an update

- **WHEN** an update is deleted
- **THEN** it no longer appears in the feed, and it is no longer the "most recent update" for the composer

#### Scenario: Project deleted

- **WHEN** a project is deleted
- **THEN** its comments and updates are deleted with it

### Requirement: Activity is reachable from the web UI

The system SHALL provide an Activity tab on the project page at `/project/:id/activity` containing a
composer with a Comment mode and an Update mode above the feed. The feed SHALL group entries under a month
heading (the current month's group has no heading), show each entry's author and date, and show an update's
health, body and progress delta. The Update mode SHALL let the owner pick the health (defaulting to "On
track"), preview the progress since the last update (as of when the mode is opened), and show the
target-date state when the project has a target date and is not completed or canceled. Both modes SHALL work on phone-width screens.

#### Scenario: Post a comment from the UI

- **WHEN** the owner types text in Comment mode and posts it
- **THEN** it appears at the top of the feed and the composer is cleared

#### Scenario: Post an update from the UI

- **WHEN** the owner switches to Update mode, picks "Off track", writes a note and posts it
- **THEN** an update with the "Off track" badge, the note and the progress delta appears at the top of the
  feed

#### Scenario: Progress preview

- **WHEN** the owner opens Update mode on a project whose last update recorded 62% and which is now at 50%
- **THEN** the composer shows "Progress since <last update date> 62% → 50%"

#### Scenario: First update preview

- **WHEN** the owner opens Update mode on a project with no earlier update
- **THEN** the composer shows the current progress without a "since" comparison

#### Scenario: Target date state

- **WHEN** the project's target date is today
- **THEN** the composer shows "Due today"; for a date in the future it shows how many days remain, and for a
  past date how many days overdue; with no target date it shows nothing

#### Scenario: Finished project

- **WHEN** the project's status is completed or canceled
- **THEN** the composer shows no target-date state, even if the date has passed

#### Scenario: Delete from the UI

- **WHEN** the owner deletes an entry after confirming
- **THEN** it disappears from the feed

### Requirement: Activity is reachable from MCP clients

The system SHALL expose MCP tools to list a project's activity feed, add a comment, and post an update,
using the same validation as the web UI. Entries written through MCP SHALL be attributed to `mcp`. Deleting
entries is not exposed over MCP.

#### Scenario: Claude posts an update

- **WHEN** an MCP client posts an update with health "on_track" and a body
- **THEN** the update is stored with source `mcp`, the progress snapshot is recorded, and it appears in the
  web feed as written by Claude

#### Scenario: Claude reads the feed

- **WHEN** an MCP client lists a project's activity
- **THEN** it receives the comments and updates newest first
