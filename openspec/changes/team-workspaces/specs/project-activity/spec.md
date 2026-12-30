# Spec Delta

## MODIFIED Requirements

### Requirement: Comment on a project

The system SHALL allow adding a comment to a project. A comment has a non-blank body and records who wrote
it (the person, and the source: `user` for the web UI, `mcp` for Claude, like issue comments) and when.

#### Scenario: Add a comment

- **WHEN** a comment with a body is added to an existing project
- **THEN** it is stored with the current time and its author, and appears in the project's feed

#### Scenario: Blank comment

- **WHEN** a comment with an empty or whitespace-only body is added
- **THEN** the system rejects it and stores nothing

#### Scenario: Unknown project

- **WHEN** a comment is added to a project id that does not exist
- **THEN** the system reports the project as not found and stores nothing

### Requirement: Delete a comment or an update

The system SHALL allow the person who wrote a comment or an update, and any admin, to delete it. Deleting one SHALL NOT affect any
other entry.

#### Scenario: Delete a comment

- **WHEN** a comment is deleted
- **THEN** it no longer appears in the feed and the other entries are unchanged

#### Scenario: Delete an update

- **WHEN** an update is deleted
- **THEN** it no longer appears in the feed, and it is no longer the "most recent update" for the composer

#### Scenario: Project deleted

- **WHEN** a project is deleted
- **THEN** its comments and updates are deleted with it

#### Scenario: Someone else's comment

- **WHEN** a member tries to delete a comment or an update that another person wrote
- **THEN** the request is refused and the entry stays
