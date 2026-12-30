# Spec Delta

## MODIFIED Requirements

### Requirement: Which new issues enter triage

When a new issue's team has triage on and no status was given, the issue SHALL start in the triage status if it was not created directly by a person, or from inside a Triage view. Issues any person creates (from the web, agent-chat or Obsidian) and recurring issues SHALL keep the team's default status. An explicitly given status SHALL always win. A connector re-sync of an existing issue SHALL NOT move it into or out of triage.

#### Scenario: Webhook issue

- **WHEN** the generic webhook creates an issue for team ENG, which has triage on
- **THEN** the issue is in ENG's Triage status

#### Scenario: Claude over MCP

- **WHEN** Claude calls `create_issue` for ENG without a status
- **THEN** the issue is in triage

#### Scenario: Owner creates

- **WHEN** the owner, an admin or a member creates an issue in ENG from the web outside a Triage view
- **THEN** the issue is in ENG's default status, not in triage

#### Scenario: Created from the Triage view

- **WHEN** a person creates an issue from ENG's Triage page
- **THEN** the issue starts in triage

#### Scenario: Explicit status

- **WHEN** Claude creates an issue for ENG with status "Todo"
- **THEN** the issue is in Todo

#### Scenario: Team without triage

- **WHEN** a webhook creates an issue for a team with triage off
- **THEN** the issue gets the team's default status as today
