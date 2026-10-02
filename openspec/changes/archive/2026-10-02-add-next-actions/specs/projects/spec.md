# Spec Delta

## ADDED Requirements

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
