# issue-links Specification

## Purpose

Lets the owner attach links to an issue — like Linear's "Add link…" — listed under the issue's Resources
with the page's icon, title and description, and recorded in the issue's activity.

## Requirements

### Requirement: Add a link

The system SHALL allow adding a URL to an issue, with an optional title, from the web UI (the issue's
"…" menu, Ctrl+L, or the Resources "+") and over MCP. An address typed without a scheme SHALL be
completed (`https://`, or `http://` for localhost); a host without a dot is accepted only with a typed scheme. Only web, `obsidian:` and `mailto:` links SHALL be
accepted.

#### Scenario: Add a link with no title

- **WHEN** a URL is added without a title
- **THEN** the link shows the page's own title and description, else the URL

#### Scenario: Add a link with a title

- **WHEN** a URL is added with a title
- **THEN** the link shows that title

#### Scenario: Page can't be read

- **WHEN** the page is unreachable, slow or not HTML
- **THEN** the link is still added, with no preview

#### Scenario: Link to a private address

- **WHEN** the URL (or a redirect from it) points at a loopback, private, link-local or other non-public address
- **THEN** the server does not fetch it; the link is still added, with no preview (unless
  `LINK_PREVIEW_ALLOW_PRIVATE=1` is set on the server)

#### Scenario: Not a link

- **WHEN** the text is not a URL, or uses another scheme (e.g. `javascript:`)
- **THEN** the system rejects it and adds nothing

#### Scenario: Same URL twice

- **WHEN** a URL the issue already has is added again
- **THEN** no second link is created; a newly typed title renames the existing one

### Requirement: Edit and remove a link

The system SHALL allow renaming a link (an empty title shows the URL) and removing it. Links of an
issue in the trash SHALL NOT change; they are kept, and come back with a restore.

#### Scenario: Remove a link

- **WHEN** a link is removed
- **THEN** it no longer shows under Resources

### Requirement: Links in the activity

Adding a link SHALL record "linked <title>" in the issue's activity, and removing one "removed the
link <title>", with who did it (`user` or `mcp`). Removing a link the same source added within the
last 5 minutes SHALL erase that entry instead of recording the removal. Renaming is not recorded.

#### Scenario: Claude adds a link

- **WHEN** a link is added over MCP
- **THEN** the activity says Claude linked it, and the issue shows up in the inbox

#### Scenario: Undo right away

- **WHEN** the owner removes a link they added a minute ago
- **THEN** neither the link nor its "linked" entry remains
