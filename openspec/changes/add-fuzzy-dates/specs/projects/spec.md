# Spec Delta

## ADDED Requirements

### Requirement: A project has a start date and a fuzzy target date

A project SHALL have an optional start date and an optional target date, each a fuzzy date (see `fuzzy-dates`)
at any resolution, settable on create and changeable or clearable on update through the web UI and MCP. An
exact `YYYY-MM-DD` target date SHALL keep its current meaning. Reading or listing projects SHALL return both
dates with their resolutions. Project lists ordered by target date SHALL order by the target's last day.

#### Scenario: Create with a range

- **WHEN** a project is created with start date `2026-06-29` and target date `2026-H2`
- **THEN** reading it returns start `2026-06-29` (day) and target `2026-H2` (half)

#### Scenario: Existing exact target

- **WHEN** a project's target date was set to `2026-11-20` before this change
- **THEN** it reads back as `2026-11-20` at day resolution

#### Scenario: Clear the start date

- **WHEN** a project's start date is updated to null
- **THEN** the project has no start date and its target date is unchanged

### Requirement: A project's start date is not after its target date

The system SHALL reject a create or update that would leave a project with a start date whose first day is
after its target date's last day, including when only one of the two is changed. A start and target in the
same period SHALL be allowed.

#### Scenario: Start after target

- **WHEN** a project targeting `2026-Q4` is updated with start date `2027-01`
- **THEN** the request is rejected and nothing changes

#### Scenario: Same period

- **WHEN** a project is given start date `2026-Q4` and target date `2026-Q4`
- **THEN** both are saved

### Requirement: The project page edits the start and target dates

The project page SHALL show the start and target dates and edit each with the fuzzy date picker. On desktop
they SHALL be two properties; on a phone, one chip reading as a range (`Jun 29 → H2 2026`, or the one that is
set), whose menu offers the start date and the target date. The create project dialog and the project list
SHALL use the same labels.

#### Scenario: Add a start date on a phone

- **WHEN** the owner taps a project's date chip on a phone, chooses "Start date" and picks Day, June 29
- **THEN** the chip reads `Jun 29 → H2 2026` for a project targeting `2026-H2`

#### Scenario: List shows the label

- **WHEN** a project targets `2026-Q4`
- **THEN** the project list shows `Q4 2026` for it
