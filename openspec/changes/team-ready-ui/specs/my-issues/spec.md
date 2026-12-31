## ADDED Requirements

### Requirement: A page with one's own issues

The system SHALL show the caller's own issues at `/my-issues` in four tabs: Assigned (assigned to them), Created (created by them or
for them by an agent), Subscribed (they follow it) and Activity (they changed or commented on it, latest first). Trashed issues
MUST NOT appear.

#### Scenario: Two people

- **WHEN** Ana creates an issue and assigns it to Sam
- **THEN** it is under Assigned for Sam and under Created for Ana, and not the other way around

#### Scenario: Finished work

- **WHEN** Assigned, Created or Subscribed contains completed or canceled issues
- **THEN** they are left out, with a count and a way to show them

#### Scenario: Unsubscribing

- **WHEN** a person unsubscribes from an issue
- **THEN** it leaves their Subscribed tab
