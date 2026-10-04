# next-actions Specification

## Purpose

Shows, for every active project, the one issue to work on next — derived from the project's open
issues rather than maintained by hand — so the owner (or Claude over MCP) can see and advance every
project at a glance.

## Requirements

### Requirement: A project's next action is derived from its open issues

The system SHALL derive a project's next action from the issues assigned to it, without storing it.
Eligible issues are those whose status type is `unstarted` or `started`, that are not in the trash, and
that are not parked: an issue is parked when it is `unstarted` and its target date's period starts after
today. `backlog`, `completed` and `canceled` issues are never eligible. Among eligible issues the next action
SHALL be the first by, in order: status type `started` before `unstarted`; the issue's milestone in the
project's milestone order, with issues that have no milestone after all milestones; priority urgent,
high, medium, low, then no priority; due date ascending, with no due date last; issue number ascending.
When no issue is eligible the project has no next action.

#### Scenario: Started beats sequence

- **WHEN** a project has an unstarted urgent issue in its first milestone and a started low-priority
  issue with no milestone
- **THEN** the started issue is the next action

#### Scenario: Milestone order before priority

- **WHEN** a project has two unstarted issues, an urgent one in its second milestone and a low one in
  its first milestone
- **THEN** the issue in the first milestone is the next action

#### Scenario: No priority sorts last

- **WHEN** two unstarted issues share a milestone, one with no priority and one with low priority
- **THEN** the low-priority issue is the next action

#### Scenario: Backlog is not eligible

- **WHEN** every open issue of a project is in a backlog status
- **THEN** the project has no next action

#### Scenario: Trashed and canceled issues are skipped

- **WHEN** the first issue by the ordering is in the trash or canceled
- **THEN** the next action is the first remaining eligible issue

#### Scenario: Promotion on completion

- **WHEN** a project's next action is moved to a completed status
- **THEN** the project's next action becomes the next eligible issue by the same ordering, with no
  other change needed

#### Scenario: Future target parks an issue

- **WHEN** today is 2026-10-03 and the first unstarted issue by the ordering targets `2027-Q1`
- **THEN** it is not the next action, and the next action is the first remaining eligible issue

#### Scenario: Current or past target is eligible

- **WHEN** today is 2026-10-03 and an unstarted issue targets `2026-Q4` or `2026-09`
- **THEN** it is eligible

#### Scenario: Started issues are never parked

- **WHEN** a started issue targets `2027`
- **THEN** it is eligible

#### Scenario: Parked issue becomes eligible

- **WHEN** an unstarted issue targets `2026-11`, and the date reaches 2026-11-01
- **THEN** it is eligible, with no other change needed

### Requirement: List next actions

The system SHALL list every project whose status is `started`, each with its id, name, goal and target
date, its next action (identifier, title, status, priority, due date, milestone name) or none, the
number of eligible issues, the number of its issues in a backlog status, and the number of parked issues.
Projects with any other status SHALL NOT be listed. The list SHALL be ordered by target date ascending
(by the target's last day), projects without a target date last, then by name.

#### Scenario: Only started projects

- **WHEN** there is one `started` project and one `paused` project
- **THEN** only the `started` project is listed

#### Scenario: Project with no next action

- **WHEN** a `started` project has no eligible issue but two backlog issues
- **THEN** it is listed with no next action, zero eligible issues, and a backlog count of 2

#### Scenario: Parked count

- **WHEN** a `started` project's only open issues are three unstarted issues targeting next year
- **THEN** it is listed with no next action, zero eligible issues, and a parked count of 3

### Requirement: Next actions view in the web UI

The system SHALL provide a Next actions view at `/projects/next`, reachable from the Projects page by a
List / Next actions toggle whose state is the URL. It SHALL show one row per listed project with the
project's name (linking to the project), its goal, and its next action. From a row the owner SHALL be
able to: open the next action's issue; change its status and priority; mark it done in one action; add
a new issue to the project; and edit the project's goal in place. Marking done SHALL update the view
immediately and offer an Undo that restores the issue's previous status. A row without a next action
SHALL show a "No next action" badge whose meaning is carried by text, not by color alone, along with
the project's backlog count and parked count when they are non-zero.

#### Scenario: Complete and promote

- **WHEN** the owner marks a project's next action done in the view
- **THEN** that issue moves to a completed status and the row shows the project's following next
  action, or the "No next action" badge if there is none

#### Scenario: Undo

- **WHEN** the owner chooses Undo after marking a next action done
- **THEN** the issue returns to its previous status and becomes the next action again

#### Scenario: Quick-add counts as a next action

- **WHEN** the owner adds an issue titled "Call the venue" from a project's row
- **THEN** a new issue with that title is created in the project in an unstarted status, so it is
  eligible as a next action

#### Scenario: Quick-add to a project with no next action

- **WHEN** the owner quick-adds an issue to a project showing "No next action"
- **THEN** the badge is replaced by the new issue as the next action

#### Scenario: Edit goal in place

- **WHEN** the owner edits a project's goal in the view and leaves the field
- **THEN** the project's goal is saved and shown on the project page too

#### Scenario: Toggle survives reload

- **WHEN** the owner switches to Next actions and reloads the page
- **THEN** the Next actions view is shown

#### Scenario: Parked issues are counted

- **WHEN** a project has no next action and two parked issues
- **THEN** its row shows "No next action" and says two issues are scheduled for later

### Requirement: Next actions view is keyboard and phone friendly

The view SHALL support the same row keyboard navigation as the issue list: moving the selection with
`j`/`k` or the arrow keys, opening the selected row's next action with Enter, and opening its status or
priority picker with `s` / `p`. These shortcuts SHALL be suspended while a text field has focus or a
dialog or popover is open. On a phone-width screen the view SHALL remain usable without hover: the
done and quick-add controls are always visible.

#### Scenario: Keyboard open

- **WHEN** the owner presses `j` twice and then Enter in the view
- **THEN** the second row's next action issue opens

#### Scenario: Typing a goal doesn't navigate

- **WHEN** the owner types "j" while editing a goal
- **THEN** the letter is typed into the goal and the selection does not move

### Requirement: Next actions over MCP

The system SHALL expose the list of next actions as an MCP tool returning the same data as the web
view, so an MCP client can answer what to work on next and complete an issue with the existing
update-issue tool.

#### Scenario: MCP lists next actions

- **WHEN** an MCP client calls the list-next-actions tool
- **THEN** it receives every `started` project with its goal and its next action or none, in the same
  order as the web view
