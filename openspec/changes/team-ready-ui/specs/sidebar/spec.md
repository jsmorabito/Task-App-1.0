## ADDED Requirements

### Requirement: Each person arranges their own sidebar

The system SHALL let each person set every sidebar page to always show, show when badged (pages with a count only) or not show,
and order the pages within their group. The arrangement MUST be saved per person and workspace and MUST NOT affect anyone else.

#### Scenario: Hiding a page

- **WHEN** a person sets Initiatives to "Don't show"
- **THEN** it leaves their sidebar on every device, is listed under "More", and still opens by address, shortcut and palette

#### Scenario: Show when badged

- **WHEN** Triage is set to "Show when badged" and an issue starts waiting in triage
- **THEN** Triage appears in the sidebar with its count, and leaves it once nothing waits

#### Scenario: A colleague

- **WHEN** one person changes their sidebar
- **THEN** a colleague's sidebar in the same workspace is unchanged

### Requirement: A short sidebar by default

The system SHALL start people with Inbox, Issues (the person's own), All issues, Upcoming and Projects, plus Triage when badged. The server owner
in the first workspace SHALL start with every page shown.

#### Scenario: A new teammate

- **WHEN** someone joins a workspace and hasn't customized anything
- **THEN** Checklist, Agent, Next actions and Initiatives are only under "More"

#### Scenario: Reset

- **WHEN** a person resets their sidebar
- **THEN** it returns to their default

### Requirement: The agent is offered only to people who can use it

The system SHALL NOT offer the agent to someone it isn't available to, except the server owner, who can set it up.

#### Scenario: The agent runs on the server owner's Claude plan

- **WHEN** another person opens the app
- **THEN** the sidebar, "More", the customize dialog, the palette and the bottom bar don't mention it
