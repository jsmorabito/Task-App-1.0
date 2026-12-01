# Spec Delta

## MODIFIED Requirements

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
