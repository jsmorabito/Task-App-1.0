# workspace-triage Specification

## Purpose
Adds a workspace-level triage above the team triages. Issues that arrive without a team wait in one unrouted queue until the owner routes them to a team, and one page shows every team's triage.

## Requirements

### Requirement: Turn workspace triage on and off

Settings SHALL have a Workspace triage switch. Turning it on SHALL ask for an identifier (suggested `IN`, validated like any team key) and create the workspace's single intake team. The intake team has triage on and its own issue numbers. Turning it off SHALL be refused while unrouted issues are waiting, including snoozed ones. Otherwise the intake team SHALL be switched off, not deleted: declined and duplicate issues it holds keep their identifiers. Turning workspace triage on again SHALL reuse the same intake team and its identifier. The identifier SHALL be changeable like any team's, with old identifiers still resolving.

#### Scenario: Enable

- **WHEN** the owner turns Workspace triage on with identifier `IN`
- **THEN** an intake team `IN` exists and "Triage" appears in the sidebar's top section

#### Scenario: Key taken

- **WHEN** the chosen identifier is already used by a team
- **THEN** the request is rejected with that reason and nothing is created

#### Scenario: Disable while not empty

- **WHEN** the owner turns Workspace triage off while IN-3 is unrouted
- **THEN** the request is refused, saying unrouted issues must be routed, declined or deleted first

#### Scenario: Disable and re-enable

- **WHEN** the owner declines IN-3, turns Workspace triage off, then on again
- **THEN** the intake team is still `IN`, IN-3 still opens, and the next unrouted issue is IN-4

### Requirement: Unrouted issues

While workspace triage is on, an issue created without a team by any source SHALL land in the intake team's triage. This covers the web create dialog's "No team" choice, `create_issue` without a team, a webhook without `teamKey`, and a connector. An issue created with a team SHALL follow that team's entry rules. While workspace triage is off, creating without a team SHALL keep today's behavior (the oldest team). The intake team SHALL never be picked as the default team.

#### Scenario: Webhook without a team

- **WHEN** the generic webhook posts an issue with no `teamKey` and workspace triage is on
- **THEN** the issue is IN-n, in the intake team's triage

#### Scenario: Workspace triage off

- **WHEN** Claude creates an issue with no team and workspace triage is off
- **THEN** it goes to the oldest regular team, as today

### Requirement: Route to team

An unrouted issue SHALL be routed to a regular team, landing either in that team's triage or accepted into the team's default status. Routing SHALL use the team-move rules: a new number in the target team, the old identifier still resolving, same-named labels, the cycle dropped, and a history row. "Into triage" SHALL be offered only when the target team has triage on. Accept, decline and duplicate SHALL also be available on unrouted issues. Accepting an unrouted issue SHALL require choosing a team, because the intake team has no workflow of its own.

#### Scenario: Route into a team's triage

- **WHEN** the owner routes IN-3 to ENG (triage on), choosing "Triage"
- **THEN** it becomes ENG-n in ENG's triage, and `IN-3` still opens it

#### Scenario: Route and accept

- **WHEN** the owner routes IN-4 to HOME choosing "Accept"
- **THEN** it becomes HOME-n in HOME's default status and shows in HOME's issue list

#### Scenario: Route over MCP

- **WHEN** Claude calls `route_issue` with `IN-5`, team `ENG` and `accept: false`
- **THEN** IN-5 lands in ENG's triage, or in ENG's default status if ENG has triage off

#### Scenario: Decline unrouted

- **WHEN** the owner declines IN-6
- **THEN** it is canceled within the intake team and leaves the queue

### Requirement: Intake team is not a regular team

The intake team SHALL NOT be listed in the sidebar's Teams section, on the Teams page, in team pickers (other than as the source of a route), or in `list_teams` (except where flagged as `intake`). It SHALL NOT be nested, be a parent, or have its triage turned off. Its statuses SHALL be fixed: Triage and Canceled. Its statuses SHALL NOT be added to, renamed or deleted from team settings. Issues SHALL NOT be moved into it; they get there only by being created there. While workspace triage is off, it SHALL also be left out of the `/triage` page and the sidebar count, and no new issue SHALL land in it.

#### Scenario: Not in Teams

- **WHEN** workspace triage is on
- **THEN** the Teams section and `/teams` don't list the intake team

#### Scenario: No moves in

- **WHEN** a request moves ENG-9 to the intake team
- **THEN** the request is rejected

### Requirement: Workspace Triage page

`/triage` SHALL show the Unrouted queue first (when workspace triage is on), then one section per triage-enabled regular team with that team's queue, in team hierarchy order, each with a count. Empty sections SHALL be collapsed. The page SHALL support the same keyboard actions as a team Triage page, plus `R` (route) on unrouted rows. `G then T` SHALL open it. The sidebar SHALL always show "Triage" under Inbox, with the count of unsnoozed issues across all queues. While triage is off everywhere, the page SHALL show an empty state that explains triage and links to turning it on for the workspace or a team. On phones it SHALL be in the Menu.

#### Scenario: Roll-up

- **WHEN** IN-3 is unrouted, ENG has two triage issues and HOME has none
- **THEN** `/triage` shows Unrouted (1), ENG (2), and HOME collapsed (0)

#### Scenario: Shortcut

- **WHEN** the owner presses `G` then `T` outside a text field
- **THEN** `/triage` opens

### Requirement: Workspace triage icon

The sidebar's workspace Triage entry SHALL use a branching ("split") icon, one line splitting into several, distinct from the Inbox's tray and the team triage's two-way arrows. The Humongous theme SHALL have a pixel sprite for it.

#### Scenario: Sidebar

- **WHEN** workspace triage is on
- **THEN** the sidebar shows Triage with the split icon next to Inbox
