# triage Specification

## Purpose
Gives each team a Linear-style Triage queue. Issues from outside sources (MCP, webhooks, connectors) wait there until the owner accepts, declines, marks them as duplicates or snoozes them, so they don't mix with planned work.

## Requirements

### Requirement: Triage status type

The system SHALL support a status type `triage`, ordered before `backlog` in a team's workflow. A team SHALL have at most one status of type `triage`. Unlike the other types, a team is NOT required to keep a triage status. The status list, `list_statuses`, and the status picker SHALL show it first when present.

#### Scenario: Order

- **WHEN** a team has triage on
- **THEN** its statuses are listed Triage, Backlog, Todo, In Progress, Done, Canceled

#### Scenario: Not required

- **WHEN** a team has no triage status
- **THEN** every status operation (add, rename, reorder, delete) behaves as it does today

#### Scenario: Only one

- **WHEN** a status of type `triage` is added to a team that already has one
- **THEN** the request is rejected

### Requirement: Turn triage on and off per team

Team settings SHALL have a Triage toggle. Turning it on SHALL create a status named "Triage" of type `triage`, and the team SHALL get a Triage entry under it in the sidebar. Turning it off SHALL ask for a replacement status when issues are in triage, move them there through the activity history, and delete the triage status. Turning it on twice SHALL be a no-op.

#### Scenario: Enable

- **WHEN** the owner turns Triage on for team ENG
- **THEN** ENG has a "Triage" status and a "Triage" entry under ENG in the sidebar

#### Scenario: Disable with issues waiting

- **WHEN** the owner turns Triage off for ENG while ENG-40 is in triage, choosing "Backlog"
- **THEN** ENG-40 is in Backlog with a status change in its history, and ENG has no triage status

### Requirement: Which new issues enter triage

When a new issue's team has triage on and no status was given, the issue SHALL start in the triage status if it was created by a source other than the owner, or from inside a Triage view. Issues the owner creates (from the web, agent-chat, Obsidian, or recurring issues) SHALL keep the team's default status. An explicitly given status SHALL always win. A connector re-sync of an existing issue SHALL NOT move it into or out of triage.

#### Scenario: Webhook issue

- **WHEN** the generic webhook creates an issue for team ENG, which has triage on
- **THEN** the issue is in ENG's Triage status

#### Scenario: Claude over MCP

- **WHEN** Claude calls `create_issue` for ENG without a status
- **THEN** the issue is in triage

#### Scenario: Owner creates

- **WHEN** the owner creates an issue in ENG from the web outside a Triage view
- **THEN** the issue is in ENG's default status, not in triage

#### Scenario: Created from the Triage view

- **WHEN** the owner creates an issue from ENG's Triage page
- **THEN** the issue starts in triage

#### Scenario: Explicit status

- **WHEN** Claude creates an issue for ENG with status "Todo"
- **THEN** the issue is in Todo

#### Scenario: Team without triage

- **WHEN** a webhook creates an issue for a team with triage off
- **THEN** the issue gets the team's default status as today

### Requirement: Triage issues stay out of normal views

Issues in a triage status SHALL be excluded from issue lists (all issues, team, project), the week board, Upcoming, Next actions, the command palette's issue search, `list_issues`, and Obsidian sync, unless the request asks for the triage type explicitly. Opening a triage issue by identifier SHALL still work everywhere.

#### Scenario: Team list

- **WHEN** ENG-41 is in triage and the owner opens ENG's issue list
- **THEN** ENG-41 is not listed

#### Scenario: Explicit filter

- **WHEN** `list_issues` is called with `stateType: "triage"`
- **THEN** only triage issues are returned

#### Scenario: Direct link

- **WHEN** the owner opens `/issue/ENG-41`
- **THEN** the issue page opens with the triage actions

#### Scenario: Obsidian

- **WHEN** an issue is created in triage
- **THEN** no note is written; one is written when the issue leaves triage (accepted, routed or declined),
  like any other issue's

### Requirement: Triage actions

An issue in triage SHALL offer four actions, each recorded in the activity history with its source:

- **Accept:** moves the issue to its team's default status, optionally adding a comment.
- **Decline:** moves it to the team's first canceled status, optionally adding a comment.
- **Mark as duplicate:** relates it as a duplicate of a chosen issue, which cancels it (existing duplicate behavior).
- **Snooze:** hides it from triage until a chosen time.

Changing a triage issue's status any other way SHALL also take it out of triage. The actions SHALL be refused for an issue that is not in triage.

#### Scenario: Accept with comment

- **WHEN** the owner accepts ENG-41 with the comment "Taking this"
- **THEN** ENG-41 is in ENG's default status, has that comment, and shows in ENG's issue list

#### Scenario: Decline

- **WHEN** the owner declines ENG-42
- **THEN** ENG-42 is in ENG's first canceled status and is no longer in triage

#### Scenario: Duplicate

- **WHEN** the owner marks ENG-43 as a duplicate of ENG-7
- **THEN** ENG-43 is canceled and has a duplicate relation to ENG-7

#### Scenario: Not in triage

- **WHEN** `accept_issue` is called for an issue in Todo
- **THEN** the request is rejected and nothing changes

### Requirement: Snooze

Snoozing a triage issue SHALL hide it from the triage queue until the chosen time, or until a comment or a change from any source other than the snooze itself, whichever comes first. A snoozed issue SHALL remain in the triage status. The queue SHALL offer a "Show snoozed" option. Unsnoozing SHALL bring it back at once. The snooze time SHALL be in the future. No background job SHALL be needed: an issue whose time passed while the server was down SHALL be shown.

#### Scenario: Snooze until tomorrow

- **WHEN** the owner snoozes ENG-44 until tomorrow 9:00
- **THEN** ENG-44 is hidden from ENG's triage until then, and listed under "Show snoozed"

#### Scenario: Woken by activity

- **WHEN** Claude comments on snoozed ENG-44 before the time
- **THEN** ENG-44 is back in the triage queue

#### Scenario: Leaving triage clears the snooze

- **WHEN** a snoozed issue is accepted
- **THEN** it has no snooze

### Requirement: Team Triage page

Each triage-enabled team SHALL have a Triage page at `/team/:key/triage`, listing its triage issues newest first. On desktop the page SHALL be a split view like the Inbox (the list plus the selected issue). It SHALL use the standard list navigation (`j`/`k`, Enter). The page and the issue page SHALL bind `1` accept, `2` decline, `3` mark as duplicate and `H` snooze, which are suspended in text fields and over dialogs like every bare-key shortcut. After an action, the selection SHALL move to the next issue.

#### Scenario: Keyboard triage

- **WHEN** the owner selects ENG-45 in ENG's Triage and presses `1`
- **THEN** the accept dialog opens; confirming accepts it and selects the next triage issue

#### Scenario: Empty

- **WHEN** a team's triage has no unsnoozed issues
- **THEN** the page shows an empty state

### Requirement: Triage over MCP

The MCP server and the agent chat SHALL offer `list_triage` (optionally by team, optionally including snoozed issues), `accept_issue`, `decline_issue` (each with an optional comment) `snooze_issue` (with an until time) and `unsnooze_issue`, plus `set_team_triage` (on, or off with an optional replacement status), `set_workspace_triage` (on with a key, or off) and `get_triage_status` (where triage is on and how many issues wait in each queue). They SHALL behave exactly like the web actions. Marking a duplicate SHALL stay `add_relation` with kind `duplicateOf`.

#### Scenario: Claude accepts

- **WHEN** Claude calls `accept_issue` for ENG-46
- **THEN** ENG-46 is in ENG's default status and its history shows the change by Claude

### Requirement: Triage icon

The triage status SHALL be drawn as a circle with two opposing arrows, a shape distinct from every other status, so it stays recognizable in the monochrome Console theme. The Humongous theme SHALL have a pixel sprite of the same idea. The sidebar's team Triage entry SHALL use the two-way-arrows icon.

#### Scenario: Console theme

- **WHEN** the Console theme is on
- **THEN** a triage issue's status icon is distinguishable from backlog, unstarted, started, completed and canceled by shape alone
