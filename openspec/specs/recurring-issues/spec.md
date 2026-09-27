# recurring-issues Specification

## Purpose

Lets the owner define a recurring issue template — like Linear's "Make recurring…" — that automatically
spawns a new real issue on a fixed schedule (every N days/weeks/months/years), without hand-recreating it
each time it comes due.

## Requirements

### Requirement: Create a recurring issue template

The system SHALL allow creating a recurring issue template with the fields to stamp onto each spawned
issue (team, title, and optionally description, priority, project, milestone, labels), a first due date,
and an interval expressed as a positive integer count and a unit of `day`, `week`, `month`, or `year`.

#### Scenario: Minimal template

- **WHEN** a template is created with only a team, a title, a first due date, and an interval of 1 week
- **THEN** the system creates it, active, with its next run set to the first due date

#### Scenario: Missing title

- **WHEN** a template is created with a blank title
- **THEN** the system rejects the request and creates nothing

#### Scenario: Non-positive interval

- **WHEN** a template is created with an interval count of 0 or less
- **THEN** the system rejects the request and creates nothing

#### Scenario: Mismatched project and milestone

- **WHEN** a template is created with a project and a milestone that belongs to a different project
- **THEN** the system rejects the request and creates nothing, the same way issue creation does

### Requirement: Spawn issues on schedule

The system SHALL periodically check active templates and, for each whose next run is due, create one real
issue with the template's stamped fields and the current due date, then advance the template's next run
forward by one interval from its previous value. A template whose next run is still due after advancing
(the server was down longer than one interval) SHALL only spawn once per check, catching up by exactly one
occurrence rather than backfilling every missed interval.

#### Scenario: Due template spawns an issue

- **WHEN** an active template's next run has passed
- **THEN** a new issue is created with the template's title, description, priority, project, milestone,
  and labels, due on the date it was spawned for, and the template's next run moves one interval forward

#### Scenario: Not yet due

- **WHEN** an active template's next run is in the future
- **THEN** no issue is created for it

#### Scenario: Long outage catches up by one occurrence

- **WHEN** an active template's next run is more than one full interval in the past
- **THEN** exactly one issue is spawned and the template's next run is set to one interval after its
  previous next run, not advanced past the current time

#### Scenario: Independent of prior spawn's status

- **WHEN** the most recently spawned issue from a template is still open (not completed or canceled)
- **THEN** the template still spawns its next issue on schedule

#### Scenario: Spawned issue is attributed to recurrence

- **WHEN** an issue is created by a recurring template
- **THEN** its creation is recorded in its activity history with a source identifying it as recurring,
  distinct from the owner, an MCP client, or a connector

### Requirement: Pause, resume, and edit a template

The system SHALL allow pausing (deactivating) and resuming (reactivating) a template, and editing its
interval, without affecting issues already spawned. A paused template SHALL NOT spawn issues.

#### Scenario: Paused template does not spawn

- **WHEN** a template is paused and its next run passes
- **THEN** no issue is created until the template is resumed

#### Scenario: Resuming does not backfill missed runs

- **WHEN** a paused template is resumed
- **THEN** its next run is set no earlier than the current time, so it does not spawn once for every
  interval that passed while paused

### Requirement: Delete a template

The system SHALL allow deleting a recurring issue template. Issues already spawned from it SHALL NOT be
deleted or otherwise changed.

#### Scenario: Delete with prior spawns

- **WHEN** a template that has already spawned issues is deleted
- **THEN** the template no longer exists and every issue it previously spawned still exists, unchanged

### Requirement: Recurring templates are reachable from the web UI

The issue creation dialog (desktop and phone) SHALL offer a way to create a template instead of a
one-off issue, capturing the first due date and the interval, with a create action distinct from
plain issue creation. A settings-adjacent page SHALL list existing templates with their team, title,
interval, next run, and active state, and allow pausing, resuming, and deleting each one.

#### Scenario: Creating a template from the issue dialog

- **WHEN** the owner enables the recurring option while creating an issue and submits it
- **THEN** a template is created instead of a single issue, and no issue exists yet until the schedule
  next runs

#### Scenario: Managing templates

- **WHEN** the owner opens the recurring templates list
- **THEN** they see every template's next run and can pause, resume, or delete it
