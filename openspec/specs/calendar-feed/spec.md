# calendar-feed Specification

## Purpose

Puts issues with a due date on the owner's own calendar (Apple, Google, …) as a read-only subscribed
iCalendar feed.

## Requirements

### Requirement: Due dates as a calendar feed

The system SHALL serve an iCalendar feed at `/calendar.ics` containing one all-day event per issue that has a
due date and whose status is not of type completed or canceled. Each event SHALL keep the same UID for the life
of the issue.

#### Scenario: Dated open issue

- **WHEN** TSK-12 "Renew passport" is due 2026-09-23 and in progress
- **THEN** the feed has an all-day event on 2026-09-23 titled "TSK-12 Renew passport" linking to the issue

#### Scenario: Rescheduled

- **WHEN** an issue's due date changes
- **THEN** its event appears on the new day with the same UID

#### Scenario: Finished or undated

- **WHEN** an issue is completed, canceled, or has no due date
- **THEN** the feed has no event for it

### Requirement: Feed access

The feed SHALL require `?token=` equal to `CALENDAR_TOKEN` when that setting is present. Without it the feed
SHALL be available only when sign-in is not enabled. A refused request SHALL get 404.

#### Scenario: Wrong or missing token

- **WHEN** `CALENDAR_TOKEN` is set and a request has no token or a different one
- **THEN** the response is 404

#### Scenario: Sign-in enabled, no calendar token

- **WHEN** sign-in is enabled and `CALENDAR_TOKEN` is not set
- **THEN** the feed is off (404) and Settings says how to turn it on

### Requirement: Subscribe from Settings

Settings SHALL show the signed-in owner the feed's full URL, a way to copy it, and a `webcal://` link that opens
the device's calendar subscription.

#### Scenario: Subscribe

- **WHEN** the owner opens Settings on the hosted app
- **THEN** they see the feed URL with its token, Copy, and Subscribe
