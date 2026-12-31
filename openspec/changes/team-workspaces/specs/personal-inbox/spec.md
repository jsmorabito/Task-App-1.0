# Spec Delta

## Purpose

Gives each person an inbox of activity on the issues they follow, with their own read and archive marks.

## ADDED Requirements

### Requirement: Subscriptions

A person SHALL be subscribed to an issue when they create it, are assigned to it or comment on it, including through Claude or the agent chat. An issue created with no person behind it SHALL subscribe the owner. A person SHALL be able to subscribe and unsubscribe on the issue page, and an explicit unsubscribe SHALL hold until they subscribe again. Being assigned to or commenting on an existing issue SHALL bring only activity from then on. After the upgrade, the owner SHALL be subscribed to every existing issue.

#### Scenario: Assigned

- **WHEN** Ana assigns an issue to Sam
- **THEN** Sam is subscribed and the assignment is in Sam's inbox

#### Scenario: Assigned an old issue

- **WHEN** Sam is assigned an issue that others have changed before
- **THEN** the assignment is unread in Sam's inbox and the earlier changes aren't

#### Scenario: Unsubscribed

- **WHEN** Sam unsubscribes from an issue and is later assigned to it
- **THEN** Sam stays unsubscribed

#### Scenario: Webhook issue

- **WHEN** a webhook creates an issue
- **THEN** it is in the owner's inbox and nobody else's

### Requirement: What reaches the inbox

A person's inbox SHALL show activity on issues they are subscribed to, except changes they made themselves in the web app, Obsidian or the agent chat; changes by triage rules and recurring issues; and other people's direct edits to a title, description or labels. Changes Claude made for them over MCP SHALL appear. Issues in the trash SHALL NOT appear.

#### Scenario: A colleague comments

- **WHEN** Sam comments on an issue Ana is subscribed to
- **THEN** it is unread in Ana's inbox and not in Sam's

#### Scenario: A colleague edits the description

- **WHEN** Sam edits the description of an issue Ana is subscribed to
- **THEN** nothing appears in Ana's inbox because of it

#### Scenario: Not subscribed

- **WHEN** Sam comments on an issue Ana isn't subscribed to
- **THEN** it isn't in Ana's inbox

### Requirement: Read and archive marks are personal

Reading, archiving and the unread count SHALL affect only the person who acted. After the upgrade, the existing marks SHALL be the owner's.

#### Scenario: Archive

- **WHEN** Ana archives an issue that is in both Ana's and Sam's inbox
- **THEN** it leaves Ana's inbox and stays in Sam's, unread
