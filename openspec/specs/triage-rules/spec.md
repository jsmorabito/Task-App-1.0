# triage-rules Specification

## Purpose
Lets the owner automate repeated triage decisions. Each triage queue (the workspace's and each team's) keeps an ordered list of rules. When an issue enters triage, the rules route it, label it, set its properties or accept it.

## Requirements

### Requirement: Rules belong to a triage queue

Each triage queue SHALL have its own ordered list of rules: one list for the workspace triage and one for each team. A rule SHALL have a name, conditions, at least one action, and an on/off state. A team's rules SHALL be editable only while that team has triage on, and the workspace's only while workspace triage is on. Turning triage off SHALL keep the rules, and turning it back on SHALL bring them back.

#### Scenario: Kept across off and on

- **WHEN** the owner turns ENG's triage off and on again
- **THEN** ENG's rules are as they were, in the same order

#### Scenario: Needs an action

- **WHEN** a rule is saved with no actions
- **THEN** it is rejected

### Requirement: When rules run

Rules SHALL run when an issue enters a triage status. That covers an issue created in triage, an issue routed into a team's triage (by the owner, over MCP, or by a rule), and an issue moved back into triage. They SHALL run once per entry, in the same change that put the issue there, so the issue never shows in a queue before its rules have run. Rules SHALL NOT run on edits to an issue that is already in triage, on a connector re-sync, or for issues already waiting when a rule is created or changed. A rule that is off SHALL NOT run.

#### Scenario: Webhook issue

- **WHEN** the generic webhook creates an issue in ENG's triage, and ENG has a rule "source is generic → label Bug"
- **THEN** the issue appears in ENG's triage already labeled Bug

#### Scenario: Not on edits

- **WHEN** the owner retitles a triage issue so that it now matches a rule
- **THEN** no rule runs

#### Scenario: Back into triage

- **WHEN** the owner sets an accepted issue's status back to Triage
- **THEN** the team's rules run on it

### Requirement: Conditions

A rule's conditions SHALL be all-of: the rule matches only when every condition holds. A condition SHALL test one of these:

- the issue's **source**: who created it (Claude over MCP, the in-app agent, the generic webhook, a connector);
- its **text**: the title, the description, or either, containing a phrase (case-insensitive);
- its **labels**: has any of the given labels, or has none of them;
- its **priority**.

Each condition SHALL accept several values, any of which satisfies it. A rule with no conditions SHALL match every issue.

#### Scenario: Any of several values

- **WHEN** a rule's condition is "title contains invoice or receipt" and an issue is titled "Receipt from Home Depot"
- **THEN** the rule matches

#### Scenario: All conditions

- **WHEN** a rule requires "source is mcp" and "title contains groceries", and Claude creates "Book flights"
- **THEN** the rule does not match

### Requirement: Actions

A matching rule SHALL apply its actions to the issue. The actions are:

- route it to another team;
- add labels;
- set the priority;
- set the assignee;
- set the project;
- accept it, into the team's default status or a named status of that team.

A rule in the workspace's list SHALL be able to route but SHALL NOT set a status other than through accept-with-route. Each change a rule makes SHALL be recorded in the issue's activity history as made by "Triage rule", and SHALL NOT bring the issue into the Inbox.

#### Scenario: Labels and priority

- **WHEN** a rule "title contains crash → label Bug, priority Urgent" matches ENG-50
- **THEN** ENG-50 has the Bug label and Urgent priority, and its timeline shows both changes by Triage rule

#### Scenario: Accept

- **WHEN** a team rule "source is mcp and title contains groceries → accept" matches
- **THEN** the issue leaves triage into the team's default status and does not appear in the queue

### Requirement: Order, chaining and conflicts

A queue's rules SHALL run top to bottom, and every matching rule SHALL apply. Labels from several rules SHALL accumulate. For priority, assignee, project and status, the first rule that sets the value SHALL win, and a later rule's different value SHALL NOT be applied. The skipped change SHALL be shown on that rule as a conflict, with the issue it happened on, until the rule next runs cleanly.

A route action SHALL end the current queue's pass, so later rules in that list do not run. When the destination team has triage on and the issue is not accepted, the destination team's rules SHALL then run on it. A queue's rules SHALL run at most once per entry, so routes that form a cycle stop.

#### Scenario: Workspace routes, team labels

- **WHEN** an unrouted issue "Song idea: …" matches the workspace rule "title contains song → route to Music", and Music has triage on with the rule "→ label Idea"
- **THEN** the issue is in Music's triage with the Idea label

#### Scenario: First wins

- **WHEN** rule 1 sets priority High and rule 2 sets priority Low, and both match
- **THEN** the issue has High priority, and rule 2 shows a conflict naming the issue

#### Scenario: Cycle

- **WHEN** ENG's rules route to OPS and OPS's rules route back to ENG
- **THEN** the issue stops in OPS's triage, and the second route is shown as a conflict

### Requirement: Managing rules on the web

Settings SHALL list the workspace's triage rules while workspace triage is on, and each team's settings SHALL list its rules while its triage is on. The owner SHALL be able to add, edit, turn off and delete a rule, and to reorder rules by dragging. Each rule SHALL show a one-line summary of its conditions and actions, and its last conflict, if any. Deleting a rule SHALL ask for confirmation.

#### Scenario: Reorder

- **WHEN** the owner drags ENG's third rule to the top
- **THEN** it runs first on the next issue that enters ENG's triage

### Requirement: Rules over MCP

The MCP server and the agent chat SHALL offer `list_triage_rules` (by team key, or the workspace's), `create_triage_rule`, `update_triage_rule` (including turning a rule on or off) and `reorder_triage_rules`. They SHALL accept the same conditions and actions as the web, naming teams, labels, statuses, projects and assignees by name. There SHALL be no MCP tool for deleting a rule.

#### Scenario: Claude adds a rule

- **WHEN** Claude calls `create_triage_rule` for team SHOP with the condition "source is mcp" and the action "accept"
- **THEN** SHOP's rules end with that rule, and the next issue Claude creates for SHOP skips its queue
