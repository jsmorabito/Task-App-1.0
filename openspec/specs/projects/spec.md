# projects Specification

## Purpose

Lets the owner group related issues into a Linear-style project — with its own name, description, status
and target date — and see, create, edit, and delete those projects from the web UI and from MCP clients.

## Requirements

### Requirement: Create a project

The system SHALL allow creating a project with a name, an optional description, an optional status
(defaulting to "planned"), and an optional target date.

#### Scenario: Minimal project

- **WHEN** a project is created with only a name
- **THEN** the system creates it with status "planned", no description, and no target date

#### Scenario: Full project

- **WHEN** a project is created with a name, description, status, and target date
- **THEN** the system creates it with exactly those values

#### Scenario: Missing name

- **WHEN** a project is created with a blank or missing name
- **THEN** the system rejects the request and creates nothing

### Requirement: List projects

The system SHALL list all projects.

#### Scenario: List after creation

- **WHEN** a project has been created
- **THEN** it appears in the project list

### Requirement: View a project

The system SHALL retrieve a single project by its id, and separately allow listing the issues currently
assigned to it.

#### Scenario: Existing project

- **WHEN** a project is retrieved by the id of a project that exists
- **THEN** the system returns its name, description, status, and target date

#### Scenario: Unknown project

- **WHEN** a project is retrieved by an id that does not correspond to any project
- **THEN** the system reports the project as not found

#### Scenario: A project's issues

- **WHEN** issues are listed filtered to a given project
- **THEN** only issues currently assigned to that project are returned

### Requirement: Update a project

The system SHALL allow updating a project's name, description, status, and target date. Fields left out of
the update are unchanged; explicitly clearing the description or target date removes that value.

#### Scenario: Rename

- **WHEN** a project is updated with a new name only
- **THEN** its name changes and its description, status, and target date are unchanged

#### Scenario: Clear the target date

- **WHEN** a project is updated with its target date explicitly cleared
- **THEN** the project has no target date afterward

#### Scenario: Change status

- **WHEN** a project's status is updated (e.g. from "planned" to "started")
- **THEN** subsequent reads of the project reflect the new status

### Requirement: Delete a project

The system SHALL allow deleting a project, which moves it to the trash rather than deleting it for good.
Deleting SHALL NOT delete the issues assigned to it: each SHALL leave the project (no project, no milestone),
and the system SHALL remember them so a restore can put them back. A project in the trash SHALL NOT be
listed, readable (except on its own page), editable, or assignable (no issue, recurring issue, milestone,
comment, update or initiative link can be added to it), and SHALL NOT appear in its initiatives or the
favorites. It SHALL be restorable for 30 days, after which the system deletes it for good with its
milestones, comments and updates; it MAY be deleted for good sooner, but only from the trash.

#### Scenario: Delete a project with issues assigned

- **WHEN** a project that has issues assigned to it is deleted
- **THEN** it no longer appears in the project list, it appears in the trash, and each formerly assigned
  issue still exists with no project

#### Scenario: Restore a project

- **WHEN** a project in the trash is restored
- **THEN** it is listed again, and each issue it had is back in it (and in its milestone, if that still
  exists) — except an issue given another project in the meantime, which stays there

#### Scenario: Undo right after deleting

- **WHEN** the owner deletes a project and clicks Undo on the confirmation toast within 5 minutes
- **THEN** the project and its issues are as they were, and the issues' activity shows no project change

#### Scenario: Assign to a trashed project

- **WHEN** an issue is created or updated with a project that is in the trash
- **THEN** the system reports the project as in the trash and changes nothing

#### Scenario: Delete for good

- **WHEN** a project in the trash is deleted for good, or has been in the trash for over 30 days
- **THEN** it no longer exists, with its milestones, comments and updates

#### Scenario: Delete asks first

- **WHEN** the owner chooses to delete a project in the web UI
- **THEN** a dialog asks for confirmation, saying it goes to the trash for 30 days and how many issues leave it

### Requirement: Assign an issue to a project

The system SHALL allow an issue's project to be set, changed, or cleared, independent of any other field
on the issue.

#### Scenario: Assign on creation

- **WHEN** an issue is created with a project specified
- **THEN** the issue is assigned to that project

#### Scenario: Reassign

- **WHEN** an existing issue's project is updated to a different project
- **THEN** the issue is now assigned to the new project and no longer counted under the old one

#### Scenario: Clear

- **WHEN** an existing issue's project is explicitly updated to none
- **THEN** the issue has no project afterward

### Requirement: Projects are reachable from the web UI

The system SHALL provide a web page listing all projects and a web page for viewing and editing a single
project, both reachable from the main navigation, and SHALL provide a way to create a project and to
assign an issue to a project from the issue's own page. The single-project page SHALL be organised into
three tabs, each with its own URL, so a tab can be linked to and survives reload and back/forward:
**Overview** (`/project/:id`: description and milestones), **Activity** (`/project/:id/activity`, see the
`project-activity` capability) and **Issues** (`/project/:id/issues`: the issues assigned to the project,
grouped by milestone). The project's status and target date SHALL be editable from every tab.

#### Scenario: Navigate to projects

- **WHEN** the owner opens the app and follows the "Projects" navigation entry
- **THEN** they see the list of all projects

#### Scenario: Open a project

- **WHEN** the owner selects a project from the list
- **THEN** they see that project's name, status and target date, and its Overview tab with the
  description and milestones

#### Scenario: See a project's issues

- **WHEN** the owner opens a project's Issues tab
- **THEN** they see the issues currently assigned to it

#### Scenario: Switch tabs

- **WHEN** the owner selects the Activity tab
- **THEN** the URL becomes `/project/:id/activity`, and reloading the page shows the same tab

#### Scenario: Assign from an issue

- **WHEN** the owner changes the project field on an issue's own page
- **THEN** the issue is reassigned to the selected project, or unassigned if "No project" is selected

### Requirement: Projects are reachable from MCP clients

The system SHALL expose listing, viewing, creating, and updating projects as MCP tools, using the same
validation rules as the web UI.

#### Scenario: MCP lists projects

- **WHEN** an MCP client calls the list-projects tool
- **THEN** it receives every project

#### Scenario: MCP creates a project

- **WHEN** an MCP client calls the create-project tool with a name
- **THEN** a new project is created, matching the same rules as web-created projects

### Requirement: A project has a goal

The system SHALL allow a project to have a goal: a single line of plain text, at most 200 characters,
describing the project's desired outcome, distinct from its description. The goal SHALL be optional,
settable when creating a project and changeable or clearable when updating one, through both the web
UI and MCP. Surrounding whitespace SHALL be trimmed, and a goal that is empty after trimming SHALL be
stored as no goal. Retrieving or listing projects SHALL include the goal. The single-project page SHALL
show the goal and allow editing it in place.

#### Scenario: Create with a goal

- **WHEN** a project is created with the goal "Ship the v1 site by launch day"
- **THEN** retrieving the project returns that goal

#### Scenario: Clear the goal

- **WHEN** a project's goal is updated to an empty or whitespace-only string
- **THEN** the project has no goal afterward

#### Scenario: Goal too long

- **WHEN** a project is created or updated with a goal longer than 200 characters
- **THEN** the system rejects the request and nothing changes

#### Scenario: Goal left out of an update

- **WHEN** a project is updated with a new name only
- **THEN** its goal is unchanged

#### Scenario: Edit on the project page

- **WHEN** the owner edits the goal on a project's page
- **THEN** the new goal is saved and shown wherever the project's goal appears

### Requirement: A project has a start date and a fuzzy target date

A project SHALL have an optional start date and an optional target date, each a fuzzy date (see `fuzzy-dates`)
at any resolution, settable on create and changeable or clearable on update through the web UI and MCP. An
exact `YYYY-MM-DD` target date SHALL keep its current meaning. Reading or listing projects SHALL return both
dates with their resolutions. Project lists ordered by target date SHALL order by the target's last day.

#### Scenario: Create with a range

- **WHEN** a project is created with start date `2026-06-29` and target date `2026-H2`
- **THEN** reading it returns start `2026-06-29` (day) and target `2026-H2` (half)

#### Scenario: Existing exact target

- **WHEN** a project's target date was set to `2026-11-20` before this change
- **THEN** it reads back as `2026-11-20` at day resolution

#### Scenario: Clear the start date

- **WHEN** a project's start date is updated to null
- **THEN** the project has no start date and its target date is unchanged

### Requirement: A project's start date is not after its target date

The system SHALL reject a create or update that would leave a project with a start date whose first day is
after its target date's last day, including when only one of the two is changed. A start and target in the
same period SHALL be allowed.

#### Scenario: Start after target

- **WHEN** a project targeting `2026-Q4` is updated with start date `2027-01`
- **THEN** the request is rejected and nothing changes

#### Scenario: Same period

- **WHEN** a project is given start date `2026-Q4` and target date `2026-Q4`
- **THEN** both are saved

### Requirement: The project page edits the start and target dates

The project page SHALL show the start and target dates and edit each with the fuzzy date picker. On desktop
they SHALL be two properties; on a phone, one chip reading as a range (`Jun 29 → H2 2026`, or the one that is
set), whose menu offers the start date and the target date. The create project dialog and the project list
SHALL use the same labels.

#### Scenario: Add a start date on a phone

- **WHEN** the owner taps a project's date chip on a phone, chooses "Start date" and picks Day, June 29
- **THEN** the chip reads `Jun 29 → H2 2026` for a project targeting `2026-H2`

#### Scenario: List shows the label

- **WHEN** a project targets `2026-Q4`
- **THEN** the project list shows `Q4 2026` for it
