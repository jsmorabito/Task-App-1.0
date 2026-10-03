# initiatives Specification

## Purpose

Lets the owner group projects under a Linear-style initiative, a larger goal with its own status, priority,
labels, target date and owning team, and see how the goal is going from the progress of its projects.

## Requirements

### Requirement: Create an initiative

The system SHALL allow creating an initiative with a name and, optionally, a Markdown description, a status,
a priority, a target date, an owning team, labels and projects. The status SHALL be one of `proposed`,
`planned`, `active`, `completed` or `canceled`, defaulting to `planned`. The priority SHALL follow issues'
scale (0 none, 1 urgent, 2 high, 3 medium, 4 low), defaulting to 0.

#### Scenario: Minimal initiative

- **WHEN** an initiative is created with only a name
- **THEN** it exists with status `planned`, priority 0, and no description, target date, team, labels or
  projects

#### Scenario: Full initiative

- **WHEN** an initiative is created with a name, description, status `proposed`, priority 2, a target date,
  a team, two labels and two projects
- **THEN** it exists with exactly those values

#### Scenario: Missing name

- **WHEN** an initiative is created with a blank or missing name
- **THEN** the request is rejected and nothing is created

#### Scenario: Unknown team or project

- **WHEN** an initiative is created with a team or a project that does not exist
- **THEN** the request is rejected as not found and nothing is created

### Requirement: List initiatives

The system SHALL list all initiatives, each with its status, priority, target date, team, labels, number of
projects and progress. The list SHALL be filterable by status and by team; a team filter SHALL include
initiatives owned by that team's sub-teams, as issue lists do.

#### Scenario: List after creation

- **WHEN** an initiative has been created
- **THEN** it appears in the initiative list

#### Scenario: Filter by team

- **WHEN** initiatives are listed for a team that has a sub-team, and one initiative is owned by the team,
  one by the sub-team and one by an unrelated team
- **THEN** the first two are returned and the third is not

### Requirement: View an initiative

The system SHALL retrieve a single initiative by id with all its fields, its labels, and its projects, each
project with its status, target date and progress.

#### Scenario: Existing initiative

- **WHEN** an initiative with two projects is retrieved
- **THEN** the result includes its fields, its labels and both projects with their progress

#### Scenario: Unknown initiative

- **WHEN** an initiative is retrieved by an id that does not exist
- **THEN** it is reported as not found

### Requirement: Update an initiative

The system SHALL allow updating an initiative's name, description, status, priority, target date, team and
labels. Fields left out SHALL be unchanged; explicitly clearing the description, target date or team SHALL
remove it; setting labels SHALL replace the whole set.

#### Scenario: Change status to proposed

- **WHEN** a `planned` initiative is updated with status `proposed`
- **THEN** later reads show status `proposed` and every other field unchanged

#### Scenario: Clear the team

- **WHEN** an initiative's team is explicitly cleared
- **THEN** it has no owning team afterward

#### Scenario: Replace labels

- **WHEN** an initiative labeled "health" and "q4" is updated with labels ["q4", "travel"]
- **THEN** its labels are exactly "q4" and "travel"

### Requirement: Initiative labels

Initiative labels SHALL be one app-wide set, separate from issue labels, matched by name without regard to
case. Assigning a label name that does not exist yet SHALL create it; assigning an existing name SHALL reuse
it. Labels SHALL be listable so a picker can offer them.

#### Scenario: New label created on first use

- **WHEN** an initiative is given the label "travel" and no initiative label with that name exists
- **THEN** the label is created and assigned

#### Scenario: Existing label reused

- **WHEN** a second initiative is given the label "Travel"
- **THEN** it gets the same label as the first, and no duplicate is created

#### Scenario: Separate from issue labels

- **WHEN** an issue label named "travel" exists and an initiative is given the label "travel"
- **THEN** a new initiative label "travel" is created, and the issue label is unchanged

### Requirement: Link projects to initiatives

The system SHALL allow adding a project to an initiative and removing it. A project MAY belong to any number
of initiatives. Adding a project that is already in the initiative SHALL change nothing; removing a project
that is not in it SHALL change nothing. Adding or removing SHALL NOT change the project itself.

#### Scenario: Add a project to two initiatives

- **WHEN** one project is added to initiative A and to initiative B
- **THEN** both initiatives list it, and the project lists both initiatives

#### Scenario: Add twice

- **WHEN** a project already in an initiative is added to it again
- **THEN** the initiative still lists the project once

#### Scenario: Remove

- **WHEN** a project is removed from an initiative
- **THEN** the initiative no longer lists it, and the project and its issues are unchanged

#### Scenario: Unknown project

- **WHEN** a project that does not exist is added to an initiative
- **THEN** the request is rejected as not found

### Requirement: Initiative progress

An initiative's progress SHALL be the percentage, rounded like project progress, of completed issues among
all non-canceled issues in its projects, counting an issue once and ignoring issues in the trash. An
initiative with no such issues SHALL report 0% progress.

#### Scenario: Rolled up across projects

- **WHEN** an initiative has two projects, one with 3 issues of which 1 is completed and the other with 1
  completed issue and 1 canceled issue
- **THEN** its progress is 50% (2 completed of 4 non-canceled issues)

#### Scenario: Trashed issues don't count

- **WHEN** a completed issue in one of its projects is moved to the trash
- **THEN** the initiative's progress is computed as if that issue did not exist

#### Scenario: Empty initiative

- **WHEN** an initiative has no projects
- **THEN** its progress is 0%

### Requirement: Delete an initiative

The system SHALL allow deleting an initiative. Deleting an initiative SHALL NOT delete or change its projects.
Deleting a project SHALL remove it from every initiative it belonged to, leaving those initiatives otherwise
unchanged.

#### Scenario: Delete an initiative with projects

- **WHEN** an initiative with two projects is deleted
- **THEN** it no longer exists, and both projects still exist unchanged

#### Scenario: Delete a project in an initiative

- **WHEN** a project that belongs to an initiative is deleted
- **THEN** the initiative still exists and no longer lists that project

### Requirement: Initiatives are reachable from the web UI

The system SHALL provide an initiatives page, listing all initiatives grouped by status with each one's
priority, progress and target date, and a way to create one there. It SHALL provide a page per initiative
at `/initiative/:id` where the name, description, status, priority, target date, team and labels can be
edited, its projects are listed with their status and progress and can be added or removed, and the
initiative can be deleted after confirmation. Both pages SHALL be reachable from the main navigation and the
command palette, and SHALL work on phones.

#### Scenario: Navigate to initiatives

- **WHEN** the owner follows the "Initiatives" navigation entry
- **THEN** they see all initiatives grouped by status

#### Scenario: Create from the palette

- **WHEN** the owner runs "New initiative" from the command palette and enters a name
- **THEN** the initiative is created and its page opens

#### Scenario: Add a project from the initiative page

- **WHEN** the owner picks a project in the initiative page's "Add project" control
- **THEN** the project appears in the initiative's project list with its progress

#### Scenario: Delete after confirmation

- **WHEN** the owner chooses to delete an initiative and confirms
- **THEN** the initiative is deleted and the owner is taken back to the initiatives page

### Requirement: A project's initiatives on the project page

The project page SHALL show the initiatives the project belongs to, each linking to its initiative page, and
SHALL let the owner add the project to another initiative or remove it from one.

#### Scenario: See a project's initiatives

- **WHEN** the owner opens a project that belongs to one initiative
- **THEN** the project page shows that initiative, linked to its page

#### Scenario: Add from the project page

- **WHEN** the owner adds the project to a second initiative from the project page
- **THEN** both initiatives are shown there, and the second initiative's page lists the project

### Requirement: Initiatives are reachable from MCP clients

The system SHALL expose listing, viewing, creating and updating initiatives, and adding a project to or
removing it from an initiative, as MCP tools, with the same validation as the web UI. Deleting an initiative
SHALL NOT be available over MCP.

#### Scenario: MCP creates an initiative

- **WHEN** an MCP client calls the create-initiative tool with a name and labels
- **THEN** an initiative is created with the same rules as one created on the web

#### Scenario: MCP links a project

- **WHEN** an MCP client calls the add-project tool with an initiative and a project
- **THEN** the initiative lists the project

#### Scenario: No delete over MCP

- **WHEN** an MCP client lists the available tools
- **THEN** there is no tool that deletes an initiative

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
