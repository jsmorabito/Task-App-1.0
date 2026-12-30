# Spec Delta

## Purpose

Records and shows which person is behind each comment and change, and through what, so a team can tell who did what.

## ADDED Requirements

### Requirement: Record the person and the source

Issue history, issue comments, project comments and project updates SHALL record both the source and the person it acted for, when there is one. Changes made with `API_TOKEN`, the local MCP server or Obsidian SHALL act for the owner. Webhooks, other connectors, triage rules and recurring issues SHALL record no person. Entries from before this change that were made by the owner, Claude, the agent chat or Obsidian SHALL belong to the owner.

#### Scenario: Two people

- **WHEN** Ana changes an issue's status and Sam comments on it
- **THEN** the activity shows the status change by Ana and the comment by Sam

#### Scenario: Webhook

- **WHEN** a webhook creates an issue
- **THEN** its activity names the connector and no person

### Requirement: Show who did it

Timelines SHALL show "You" for the viewer's own changes in the web app and the person's current name for others'. Changes through Claude or the agent chat SHALL name both, such as "Claude (Sam)". A deactivated person's name SHALL still be shown.

#### Scenario: Same entry, two viewers

- **WHEN** Ana and Sam both open an issue that Sam changed
- **THEN** Sam sees "You" and Ana sees "Sam"

#### Scenario: Through Claude

- **WHEN** Claude, connected by Sam, changes an issue
- **THEN** Ana sees the change by "Claude (Sam)"

### Requirement: One person's edits never merge with another's

Combining quick successive edits into one entry, and erasing an entry that was undone, SHALL happen only between changes with the same person and the same source.

#### Scenario: Two people within a minute

- **WHEN** Ana sets the priority to High and Sam sets it to Low a minute later
- **THEN** the activity shows both changes, each with its author

#### Scenario: Reverted by someone else

- **WHEN** Ana changes the status and Sam changes it back a minute later
- **THEN** the activity shows both changes
