# sub-teams Specification

## Purpose

Linear's sub-teams: nest a team under a parent team to reflect how work is organized. A parent team's views
include its sub-teams' work, and sub-teams share the parent's labels. Everyone in a workspace sees every team, so Linear's team
membership, privacy and admin rules don't apply; statuses, cycles and estimates stay per team (no inheritance yet).

## Requirements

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

### Requirement: Parent views include sub-teams

Listing a team's issues (`/team/:key`, its week board, `issue.list` / `list_issues` with a team) SHALL include
the issues of all its sub-teams at any depth, unless `includeSubTeams: false` is passed.

#### Scenario: Parent list

- **WHEN** ENG-3 is in Frontend, a sub-team of Engineering
- **THEN** Engineering's list shows ENG-3, and with `includeSubTeams: false` it doesn't

### Requirement: Inherited labels

An issue or recurring template SHALL resolve a label name to a label of its own team or one of its ancestors,
the nearest team first; a name none of them has SHALL become a new label of the issue's own team.

#### Scenario: Reuse the parent's label

- **WHEN** Engineering has label "bug" and a Frontend issue is labeled "bug"
- **THEN** the issue uses Engineering's "bug" label, not a new copy

### Requirement: Labels used elsewhere are offered

The label list for a team (`label.list`, the label picker) SHALL offer the team's own and its ancestors' labels
and, after them, every other team's labels, one per name ignoring case (the team's own chain wins). Picking a label
of an unrelated team SHALL give the issue's team its own label of that name, in the same color.

#### Scenario: Pick another team's label

- **WHEN** Design has label "rug" (purple) and a Tasks issue is labeled "rug" from the picker
- **THEN** Tasks gets its own purple "rug" label, and Design's issues keep Design's

### Requirement: Un-nesting keeps labels

When a team's ancestors change (un-nested or moved), any label its issues or recurring templates use that belongs
to a team no longer among its ancestors SHALL be replaced by a copy owned by the team (same name and color), for
the team and each of its sub-teams. No issue loses a label; unused inherited labels simply stop being available.

#### Scenario: Un-nest

- **WHEN** Frontend, whose issue uses Engineering's "bug", is un-nested
- **THEN** that issue now has Frontend's own "bug" label, and Engineering's issues keep Engineering's
