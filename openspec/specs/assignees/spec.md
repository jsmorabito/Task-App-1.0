# assignees Specification

## Purpose

Lets the owner assign an issue to themselves or to an agent (Claude, a local model, anything that
works through MCP), like Linear's assignee, so work can be handed over and found again.

## Requirements

### Requirement: Assignees are the owner and agents

The system SHALL keep exactly one owner assignee and any number of agents, with names unique
case-insensitively. An issue SHALL have at most one assignee. Over the API and MCP the owner SHALL
always be addressable as "me", whatever nickname it has.

#### Scenario: Assign by name

- **WHEN** an issue is created or updated with `assignee` "me" or an agent's name
- **THEN** the issue reports that assignee, and the change appears in its activity

#### Scenario: Unknown agent name

- **WHEN** an issue is assigned to a name no agent has
- **THEN** that agent is created and assigned, and assigning to it again in any letter case reuses it

#### Scenario: Unassign

- **WHEN** `assignee` is null, empty, or one of "none", "unassigned", "nobody", "null"
- **THEN** the issue has no assignee, and no agent with that word as its name is created

### Requirement: Nickname and agents are managed in Settings

The owner SHALL be able to set a nickname that replaces "Me", add agents, give an agent a picture and
remove an agent. An agent MUST NOT be named "Me" or share a name with the owner's nickname.

#### Scenario: Remove an agent

- **WHEN** an agent that holds issues is removed
- **THEN** each of those issues (trashed ones too) becomes unassigned, with an activity entry saying so

### Requirement: Recurring issues carry the assignee

A recurring-issue template MAY have an assignee, and each issue it spawns SHALL be assigned to it.

#### Scenario: Spawned issue

- **WHEN** a template with an assignee spawns an issue
- **THEN** the new issue has that assignee

### Requirement: Assignee is visible and editable where issues are listed

The assignee SHALL be shown, and changeable with a picker (or `A` on the selected row), on the issue
page, list rows, week-board cards, Next actions rows and the issue's right-click menu, and SHALL be
filterable over MCP.

#### Scenario: Agent picture

- **WHEN** an agent has a picture, or is named Claude
- **THEN** that picture (or the Claude icon) is shown instead of the generic agent icon
