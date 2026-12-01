# calendar-feed Specification

## Purpose

Puts issues with a due date on the owner's own calendar (Apple, Google, …) as a read-only subscribed
iCalendar feed.

## Requirements

### Requirement: Due dates as a calendar feed

The system SHALL serve an iCalendar feed at `/calendar.ics` containing one all-day event per issue that has a
due date and whose status is not of type triage, completed or canceled. Each event SHALL keep the same UID for
the life of the issue.

#### Scenario: Dated open issue

- **WHEN** TSK-12 "Renew passport" is due 2026-09-23 and in progress
- **THEN** the feed has an all-day event on 2026-09-23 titled "TSK-12 Renew passport" linking to the issue

#### Scenario: Rescheduled

- **WHEN** an issue's due date changes
- **THEN** its event appears on the new day with the same UID

#### Scenario: Finished or undated

- **WHEN** an issue is completed, canceled, or has no due date
- **THEN** the feed has no event for it

#### Scenario: In triage

- **WHEN** an issue with a due date is in triage
- **THEN** the feed has no event for it until it is accepted

### Requirement: Feed access

The feed SHALL require a `?token=`: `CALENDAR_TOKEN` when that setting is present, otherwise a value derived
from `SESSION_SECRET`, so the feed is available with no extra setting wherever sign-in is enabled. Only when
neither is set (sign-in off) SHALL the feed be open. A refused request SHALL get 404.

#### Scenario: Wrong or missing token

- **WHEN** a token is required and a request has no token or a different one
- **THEN** the response is 404

#### Scenario: Sign-in enabled, no calendar token

- **WHEN** sign-in is enabled and `CALENDAR_TOKEN` is not set
- **THEN** the feed works with the derived token, and Settings shows the URL containing it

#### Scenario: Revoke

- **WHEN** `CALENDAR_TOKEN` is set to a new value
- **THEN** URLs with the previous token get 404

### Requirement: Subscribe from Settings

Settings SHALL show the signed-in owner the feed's full URL, a way to copy it, and a `webcal://` link that opens
the device's calendar subscription.

#### Scenario: Subscribe

- **WHEN** the owner opens Settings on the hosted app
- **THEN** they see the feed URL with its token, Copy, and Subscribe
