# issue-reminders Specification

## Purpose

Lets the owner ask to be reminded about an issue at a chosen time — like Linear's "Remind me" — so it
comes back to their attention in the inbox without changing the issue itself (status, due date).

## Requirements

### Requirement: Set, reschedule and cancel a reminder

The system SHALL allow setting a reminder on an issue for a future time, from the web UI and over MCP.
An issue SHALL have at most one pending reminder: setting another replaces it. Cancelling SHALL remove
only the pending reminder.

#### Scenario: Set a reminder

- **WHEN** a reminder is set on an issue for a time in the future
- **THEN** the issue reports it as its pending reminder, and the issue is not yet in the inbox

#### Scenario: Time in the past

- **WHEN** a reminder is set for a time that is not in the future
- **THEN** the system rejects the request and sets nothing

#### Scenario: Reschedule

- **WHEN** a reminder is set on an issue that already has a pending one
- **THEN** the new time replaces the old one

#### Scenario: Cancel

- **WHEN** the pending reminder is cancelled
- **THEN** the issue has no pending reminder, and reminders that already came due stay in the inbox

### Requirement: Due reminders land in the inbox

When a reminder's time passes, the issue SHALL appear in the inbox as unread with the event "You asked to
be reminded about this issue", even though the owner set it. It SHALL follow the inbox's read and archive
rules like any other event, SHALL come due even if the server was down at that moment, and SHALL NOT show
for an issue in the trash.

#### Scenario: Reminder comes due

- **WHEN** a reminder's time passes
- **THEN** the issue is in the inbox, unread, its latest event being the reminder, and it no longer has a
  pending reminder

#### Scenario: Trashed issue

- **WHEN** an issue with a due reminder is moved to the trash
- **THEN** it is not in the inbox

### Requirement: Quick picks and typed times

The web UI SHALL offer, as Linear does: an hour from now; tomorrow, next Monday and a month from now at
9:00 AM local time; a custom date and time; and a field that reads typed times such as "4 pm", "2 days",
"in 5 weeks", "tomorrow 4pm", "friday" or "oct 5", offering only future times.

#### Scenario: Typed time

- **WHEN** the owner types "2 days" on a Wednesday
- **THEN** the offered time is Friday at 9:00 AM
