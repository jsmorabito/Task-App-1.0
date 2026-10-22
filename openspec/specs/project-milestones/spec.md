# project-milestones Specification

## Purpose

Lets the owner split a project into Linear-style milestones — named checkpoints with an optional target date —
assign the project's issues to them, and see each milestone's progress, from the web UI and MCP clients.

## Requirements

### Requirement: Create a milestone

The system SHALL allow creating a milestone in an existing project with a name, an optional description, and an
optional target date.

#### Scenario: Minimal milestone

- **WHEN** a milestone is created in a project with only a name
- **THEN** the system creates it in that project with no description and no target date

#### Scenario: Unknown project

- **WHEN** a milestone is created for a project that does not exist
- **THEN** the system reports the project as not found and creates nothing

#### Scenario: Missing name

- **WHEN** a milestone is created with a blank name
- **THEN** the system rejects the request and creates nothing

### Requirement: List a project's milestones with progress

The system SHALL list a project's milestones in their manual order, each with the number of its issues that
are not canceled and how many of those are completed. A newly created milestone SHALL come last.

#### Scenario: Progress counts

- **WHEN** a milestone has three issues — one completed, one in progress, one canceled
- **THEN** its progress is reported as 1 completed of 2

#### Scenario: Order

- **WHEN** a project's milestones have been reordered, whatever their target dates
- **THEN** they are listed in that order

#### Scenario: New milestones go last

- **WHEN** a milestone is created in a project that already has milestones
- **THEN** it is listed after all of them, regardless of target dates

### Requirement: Update a milestone

The system SHALL allow updating a milestone's name, description, and target date. Omitted fields are unchanged;
explicitly clearing the description or target date removes it. A milestone cannot be moved to another project.

#### Scenario: Clear target date

- **WHEN** a milestone is updated with its target date explicitly cleared
- **THEN** it has no target date afterward and its other fields are unchanged

### Requirement: Delete a milestone

The system SHALL allow deleting a milestone. Its issues SHALL NOT be deleted and SHALL stay in the project, with
no milestone.

#### Scenario: Delete a milestone with issues

- **WHEN** a milestone that has issues is deleted
- **THEN** the milestone no longer exists and each of its issues still exists, in the same project, with no
  milestone

#### Scenario: Delete the project

- **WHEN** a project that has milestones is deleted
- **THEN** its milestones are deleted too, and its issues remain with no project and no milestone

### Requirement: An issue's milestone belongs to the issue's project

The system SHALL keep every issue's milestone within the issue's project.

#### Scenario: Assigning a milestone sets the project

- **WHEN** an issue with no project (or a different project) is assigned a milestone, without a project being
  specified
- **THEN** the issue is assigned to the milestone and to the milestone's project

#### Scenario: Mismatched project and milestone

- **WHEN** an issue is created or updated with a project and a milestone that belongs to a different project
- **THEN** the system rejects the request and changes nothing

#### Scenario: Changing the project clears the milestone

- **WHEN** an issue with a milestone is moved to another project, or its project is cleared
- **THEN** the issue no longer has a milestone

#### Scenario: Clear the milestone

- **WHEN** an issue's milestone is explicitly cleared
- **THEN** the issue has no milestone and stays in its project

### Requirement: Milestones are reachable from the web UI

The project page SHALL show the project's milestones with their progress and target dates, allow adding,
renaming, re-dating, and deleting them, and group the project's issues by milestone. The issue page and the
create-issue dialog SHALL allow choosing a milestone of the issue's project.

#### Scenario: Assign from an issue

- **WHEN** the owner picks a milestone on the page of an issue that belongs to a project
- **THEN** the issue is assigned to that milestone and appears under it on the project page

### Requirement: Milestones are reachable from MCP clients

The system SHALL expose listing, creating, and updating milestones as MCP tools, and SHALL accept a milestone
on the issue create/update tools, with the same rules as the web UI.

#### Scenario: MCP assigns a milestone

- **WHEN** an MCP client updates an issue with a milestone id
- **THEN** the issue is assigned to that milestone and its project

### Requirement: Reorder milestones

The system SHALL allow setting the order of a project's milestones by giving the complete list of its milestone
ids in the desired order, from the web UI (by dragging) and from MCP clients.

#### Scenario: Reorder

- **WHEN** a project's milestones A, B, C are reordered to C, A, B
- **THEN** subsequent listings return C, A, B

#### Scenario: Incomplete or foreign list

- **WHEN** a reorder omits one of the project's milestones, repeats one, or includes a milestone of another
  project
- **THEN** the system rejects the request and the order is unchanged
