# Spec Delta

## ADDED Requirements

### Requirement: An initiative has a start date and a fuzzy target date

An initiative SHALL have an optional start date and an optional target date, each a fuzzy date (see
`fuzzy-dates`) at any resolution, settable on create and changeable or clearable on update through the web UI
and MCP. An exact `YYYY-MM-DD` target date SHALL keep its current meaning. Reading or listing initiatives SHALL
return both dates with their resolutions, and an initiative's projects SHALL be listed with theirs.

#### Scenario: Create with a range

- **WHEN** an initiative is created with start date `2026-Q3` and target date `2027`
- **THEN** reading it returns start `2026-Q3` (quarter) and target `2027` (year)

#### Scenario: Projects carry their dates

- **WHEN** an initiative includes a project targeting `2026-H2`
- **THEN** viewing the initiative lists that project with target `2026-H2`

### Requirement: An initiative's start date is not after its target date

The system SHALL reject a create or update that would leave an initiative with a start date whose first day is
after its target date's last day, including when only one of the two is changed.

#### Scenario: Start after target

- **WHEN** an initiative targeting `2026` is updated with start date `2027-02-01`
- **THEN** the request is rejected and nothing changes

### Requirement: The initiative page edits the start and target dates

The initiative page SHALL show the start and target dates and edit each with the fuzzy date picker, as the
project page does (two properties on desktop, one range chip with a menu on phones). The initiatives list, the
create initiative dialog and the initiative page's project rows SHALL show the dates by label.

#### Scenario: Pick a year target

- **WHEN** the owner opens an initiative's target date picker, chooses Year and picks 2027
- **THEN** the initiative's target becomes `2027` and the page and list show `2027`
