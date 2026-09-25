# Spec Delta

## MODIFIED Requirements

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
