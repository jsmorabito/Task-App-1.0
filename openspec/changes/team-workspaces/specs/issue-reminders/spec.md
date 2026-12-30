# Spec Delta

## MODIFIED Requirements

### Requirement: Set, reschedule and cancel a reminder

The system SHALL allow setting a reminder on an issue for a future time, from the web UI and over MCP.
A reminder SHALL belong to the person who set it, and only they SHALL see it. A person SHALL have at most
one pending reminder per issue: setting another replaces it. Cancelling SHALL remove
only that person's pending reminder.

#### Scenario: Set a reminder

- **WHEN** a reminder is set on an issue for a time in the future
- **THEN** the issue reports it to them as its pending reminder, and it is not yet in their inbox because of it

#### Scenario: Time in the past

- **WHEN** a reminder is set for a time that is not in the future
- **THEN** the system rejects the request and sets nothing

#### Scenario: Reschedule

- **WHEN** a reminder is set by a person who already has a pending one on that issue
- **THEN** the new time replaces the old one

#### Scenario: Cancel

- **WHEN** the pending reminder is cancelled
- **THEN** the person has no pending reminder on the issue, and reminders that already came due stay in the inbox

#### Scenario: Two people

- **WHEN** Ana and Sam each set a reminder on one issue, and Ana cancels the one Ana set
- **THEN** Sam's reminder is unchanged

### Requirement: Due reminders land in the inbox

When a reminder's time passes, the issue SHALL appear as unread in the inbox of the person who set it, and nobody else's, with the event "You asked to
be reminded about this issue", even though they set it themselves and even if they are not subscribed to the issue. It SHALL follow the inbox's read and archive
rules like any other event, SHALL come due even if the server was down at that moment, and SHALL NOT show
for an issue in the trash.

#### Scenario: Reminder comes due

- **WHEN** a reminder's time passes
- **THEN** the issue is in that person's inbox, unread, its latest event being the reminder, and it no longer has a
  pending reminder

#### Scenario: Trashed issue

- **WHEN** an issue with a due reminder is moved to the trash
- **THEN** it is not in the inbox
