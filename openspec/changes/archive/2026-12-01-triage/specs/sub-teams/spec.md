# Spec Delta

## MODIFIED Requirements

### Requirement: Team hierarchy

A team MAY have one parent team, set when it is created or changed later (web: Teams page and create dialog;
MCP: `set_team_parent`). Setting no parent un-nests it. A team's sub-teams move with it. The system SHALL reject
a team nested under itself or one of its own sub-teams, and any change that makes the hierarchy deeper than five
levels (a top-level team is level 1). The workspace's intake team (see workspace-triage) SHALL NOT take part: the
system SHALL reject nesting it or nesting any team under it. `team.list` / `list_teams` SHALL return teams in hierarchy
order, each followed by its sub-teams, with a `depth` (0 = top level). The intake team SHALL NOT be part of that order.

#### Scenario: Create a sub-team

- **WHEN** the owner creates team "Frontend" with parent "Engineering"
- **THEN** it is listed right under Engineering, indented, in the sidebar and on the Teams page

#### Scenario: Cycle

- **WHEN** Engineering > Frontend exists and the owner sets Engineering's parent to Frontend
- **THEN** the change is rejected and nothing moves

#### Scenario: Too deep

- **WHEN** a hierarchy is already five levels deep
- **THEN** creating a team under its deepest team is rejected, and the parent picker doesn't offer it

#### Scenario: Intake team

- **WHEN** a request sets the intake team's parent, or sets a team's parent to the intake team
- **THEN** the request is rejected and nothing moves
