# Spec Delta

## ADDED Requirements

### Requirement: Assign a colleague

Pickers SHALL list the signed-in person first, then other active people, then agents. Any active person SHALL be assignable by name on the web, in the agent chat and over MCP. Recurring issues and triage rules SHALL keep the person chosen when they were set up, whoever set them up.

#### Scenario: Assign by name

- **WHEN** Ana assigns an issue to "sam"
- **THEN** the issue is assigned to the person Sam, and no agent is created

#### Scenario: Recurring issue for a colleague

- **WHEN** a recurring issue assigned to Sam creates its next issue
- **THEN** that issue is assigned to Sam

#### Scenario: Deactivated person

- **WHEN** someone assigns an issue to a deactivated person by name
- **THEN** the request is refused, and no agent with that name is created

#### Scenario: Find a deactivated person's issues

- **WHEN** issues are listed by a deactivated person's name
- **THEN** the issues still assigned to them are returned

#### Scenario: Renamed while being picked

- **WHEN** Ana picks Sam on the web, Sam changes his name, and Ana then saves
- **THEN** the issue is assigned to Sam under his new name, and no agent is created

## MODIFIED Requirements

### Requirement: Assignees are people and agents

The system SHALL keep one assignee per person and any number of agents, with names unique
case-insensitively across both. An issue SHALL have at most one assignee. Over the API and MCP, "me"
SHALL be the person the request acts for, whatever their name. A request that acts for no person SHALL
NOT be able to use "me".

#### Scenario: Assign by name

- **WHEN** an issue is created or updated with `assignee` "me", a person's name or an agent's name
- **THEN** the issue reports that assignee, and the change appears in its activity

#### Scenario: "me" for two people

- **WHEN** Ana and Sam each assign an issue to "me"
- **THEN** Ana's is assigned to Ana and Sam's to Sam

#### Scenario: Unknown agent name

- **WHEN** an issue is assigned to a name no person or agent has
- **THEN** an agent with that name is created and assigned, and assigning to it again in any letter case reuses it

#### Scenario: Unassign

- **WHEN** `assignee` is null, empty, or one of "none", "unassigned", "nobody", "null"
- **THEN** the issue has no assignee, and no agent with that word as its name is created

### Requirement: Nickname and agents are managed in Settings

Each person SHALL be able to change their own name and picture. Anyone SHALL be able to add agents, give
an agent a picture and remove an agent. A person or an agent MUST NOT be named "Me" or share a name
with another person or agent, except that the owner of a one-person workspace MAY keep the default "Me".

#### Scenario: Remove an agent

- **WHEN** an agent that holds issues is removed
- **THEN** each of those issues (trashed ones too) becomes unassigned, with an activity entry saying so

#### Scenario: Owner still called "Me"

- **WHEN** the owner, still named "Me", creates the first invite
- **THEN** they are asked to choose a name first

## RENAMED Requirements

- FROM: `### Requirement: Assignees are the owner and agents`
- TO: `### Requirement: Assignees are people and agents`
