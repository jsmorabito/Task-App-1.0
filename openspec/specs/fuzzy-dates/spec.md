# fuzzy-dates Specification

## Purpose

Lets a date name a period rather than a day — a month, quarter, half-year or year — as Linear's start and target
dates do, so plans can be recorded at the precision they are made. Defines the value (its token, period bounds,
label and overdue rule) and the picker that sets one; the `projects`, `initiatives` and `issue-target-dates`
capabilities use it.

## Requirements

### Requirement: A fuzzy date is a period at one of five resolutions

A fuzzy date SHALL name one calendar period at a resolution of `day`, `month`, `quarter`, `half` or `year`,
written as one token: `YYYY-MM-DD`, `YYYY-MM`, `YYYY-Qn` (n 1–4), `YYYY-Hn` (n 1–2) or `YYYY`. Every
interface that accepts a fuzzy date SHALL accept these tokens and reject anything else. Quarters and halves
follow the calendar year. A fuzzy date is fixed: it SHALL NOT move as time passes.

#### Scenario: Each resolution parses

- **WHEN** the tokens `2026-10-15`, `2026-11`, `2026-Q4`, `2026-H2` and `2026` are given
- **THEN** they are accepted as a day, a month, a quarter, a half-year and a year respectively

#### Scenario: Invalid token

- **WHEN** the token `2026-Q5`, `2026-13`, `2026-02-30` or `next month` is given
- **THEN** the request is rejected and nothing changes

#### Scenario: Next month stays fixed

- **WHEN** the owner picks next month on 2026-10-03, and it is later 2026-12-01
- **THEN** the date is still November 2026

### Requirement: A fuzzy date has a first and a last day

Each fuzzy date SHALL span from the first day to the last day of its period. Wherever a fuzzy date is
compared or sorted, a start date SHALL be compared by its first day and a target date by its last day.
Every read of a fuzzy date SHALL return its token and its resolution.

#### Scenario: Period bounds

- **WHEN** the fuzzy date is `2026-Q4`
- **THEN** it spans 2026-10-01 to 2026-12-31

#### Scenario: Sorting targets

- **WHEN** one target date is `2026-11` and another is `2026-11-20`
- **THEN** the `2026-11-20` target sorts first, because November as a whole ends on the 30th

### Requirement: A fuzzy date is overdue only after its period ends

A fuzzy target date SHALL count as overdue only once today, in local calendar time, is after the last day of
its period. Anything that shows a target as due, due soon or overdue SHALL use that rule. A target whose
resolution is not `day` SHALL be described by its period, not by a day countdown, until it is overdue.

#### Scenario: Within the quarter

- **WHEN** a target date is `2026-Q4` and today is 2026-12-31
- **THEN** it is not overdue

#### Scenario: Quarter has ended

- **WHEN** a target date is `2026-Q4` and today is 2027-01-01
- **THEN** it is overdue

### Requirement: A fuzzy date has a short label

The web UI SHALL label a fuzzy date by its resolution: a day as `Oct 15`, a month as `Nov`, a quarter as
`Q4 2026`, a half-year as `H2 2026` and a year as `2026`. A day or a month SHALL add its year when that is
not the current year. The full token SHALL be available on hover. A start and a target date shown together
SHALL read as a range, e.g. `Jun 29 → H2 2026`.

#### Scenario: Labels this year

- **WHEN** today is in 2026 and the dates are `2026-10-15`, `2026-11`, `2026-Q4`, `2026-H2` and `2026`
- **THEN** they read `Oct 15`, `Nov`, `Q4 2026`, `H2 2026` and `2026`

#### Scenario: Label in another year

- **WHEN** today is in 2026 and the date is `2027-02`
- **THEN** it reads `Feb 2027`

#### Scenario: Range

- **WHEN** a project starts on `2026-06-29` and targets `2026-H2`
- **THEN** its dates read `Jun 29 → H2 2026`

### Requirement: Fuzzy dates are set with one picker

The web UI SHALL set every fuzzy date with one picker that has a tab per resolution the field allows (Day,
Month, Quarter, Half-year, Year), opening on the current value's resolution. Day SHALL show a month calendar,
Month the twelve months of a year, Quarter four quarters, Half-year two halves, and Year a list of years.
Each tab SHALL navigate between years. A set date SHALL be clearable. On a phone the picker SHALL be a modal
card; on desktop a popover.

#### Scenario: Pick a quarter

- **WHEN** the owner opens a target date picker, chooses the Quarter tab and picks Q1 of 2027
- **THEN** the target date becomes `2027-Q1` and the picker closes

#### Scenario: Only allowed resolutions

- **WHEN** a field does not allow day resolution
- **THEN** its picker has no Day tab

#### Scenario: Clear

- **WHEN** the owner clears a set date in the picker
- **THEN** the field has no date afterward
