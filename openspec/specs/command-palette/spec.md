# command-palette Specification

## Purpose

A keyboard-first launcher for the web app: search for an issue, jump to a view, or run a common action from
one overlay, without reaching for the sidebar or the mouse.

## Requirements

### Requirement: Opening and closing the palette

The system SHALL open the command palette when the user presses Cmd+K or Ctrl+K anywhere in the signed-in
app, including while a text field is focused, and SHALL suppress the browser's own handling of that shortcut.
Pressing the shortcut while the palette is open SHALL close it. The system SHALL also close the palette on
Escape, on a click outside it, and after a command has run. The sidebar SHALL show a visible control that
opens the palette and states the shortcut for the user's platform (⌘K on macOS, Ctrl K elsewhere).

#### Scenario: Open from anywhere

- **WHEN** the user presses Cmd+K or Ctrl+K on the issue list, the week board, an issue page or Settings
- **THEN** the palette opens over the current page and its search field has focus

#### Scenario: Open while typing

- **WHEN** the user presses Cmd+K or Ctrl+K while focus is in a text field (for example a comment box)
- **THEN** the palette opens and the browser's default action for the shortcut does not run

#### Scenario: Toggle closed

- **WHEN** the palette is open and the user presses Cmd+K or Ctrl+K
- **THEN** the palette closes

#### Scenario: Dismiss

- **WHEN** the palette is open and the user presses Escape or clicks outside it
- **THEN** the palette closes and no command runs

#### Scenario: Open from the sidebar

- **WHEN** the user clicks the palette control in the sidebar
- **THEN** the palette opens exactly as it does from the shortcut

#### Scenario: Not over the create dialog

- **WHEN** the New issue dialog is open and the user presses Cmd+K or Ctrl+K
- **THEN** the palette does not open

#### Scenario: Reset on reopen

- **WHEN** the user closes the palette with text typed in the search field and opens it again
- **THEN** the search field is empty

### Requirement: Keyboard operation

The system SHALL let the user operate the palette entirely from the keyboard: the search field SHALL take
focus on open, the up and down arrow keys SHALL move the highlight through the visible results, and Enter
SHALL run the highlighted result. The first result SHALL be highlighted whenever the results change. When
the palette closes, focus SHALL return to the element that had it before the palette opened.

#### Scenario: Run the highlighted result

- **WHEN** the user types a query, presses the down arrow once and then Enter
- **THEN** the second result runs and the palette closes

#### Scenario: Default highlight

- **WHEN** the user types a query that has at least one result
- **THEN** the first result is highlighted, and pressing Enter runs it

#### Scenario: Focus restored

- **WHEN** the palette closes after being opened from a focused text field
- **THEN** focus is back in that text field

### Requirement: Issue search

The system SHALL search issues from the palette by identifier (for example `TSK-12`) and by title, ignoring
case, and SHALL list the matches with each issue's identifier, title and status. The best matches SHALL come
first. Issues in every status, including completed and canceled, SHALL be searchable. Selecting an issue
SHALL close the palette and open that issue's page. Issues SHALL be listed only while the search field is
not empty, so the empty palette shows commands rather than an arbitrary slice of the backlog.

#### Scenario: Find by title

- **WHEN** the user types part of an issue's title in any letter case
- **THEN** that issue appears in the results with its identifier, title and status

#### Scenario: Find by identifier

- **WHEN** the user types `tsk-12`
- **THEN** the issue `TSK-12` is the first issue result

#### Scenario: Open a result

- **WHEN** the user selects an issue result
- **THEN** the palette closes and the app shows that issue's page

#### Scenario: Finished issues are found

- **WHEN** the user types the title of a completed or canceled issue
- **THEN** that issue appears in the results

#### Scenario: Empty query lists no issues

- **WHEN** the palette opens and nothing has been typed
- **THEN** the results contain commands only, with no issues

#### Scenario: No matches

- **WHEN** the query matches no issue and no command
- **THEN** the palette shows a "no results" message and Enter does nothing

#### Scenario: Go to an identifier directly

- **WHEN** the user types a complete issue identifier such as `TSK-812` that is not among the issues the
  palette has loaded
- **THEN** the palette offers a "Go to TSK-812" result that opens that issue's page

#### Scenario: Issues unavailable

- **WHEN** the issue list is still loading or fails to load
- **THEN** commands remain available and the palette says issues are loading or could not be loaded

### Requirement: Navigation commands

The system SHALL offer navigation commands for the views the app has: All issues, Week board, Settings, and,
for each team, that team's issue list and that team's week board. Team commands SHALL be labelled with the
team's name and key. The commands SHALL be searchable by their labels. Running one SHALL close the palette
and navigate to that view.

#### Scenario: Global views

- **WHEN** the palette opens with an empty query
- **THEN** it lists All issues, Week board and Settings

#### Scenario: One entry per team view

- **WHEN** the workspace has a team named "Tasks" with key `TSK`
- **THEN** the palette lists an issue-list command and a week-board command for that team, labelled with
  "Tasks" and `TSK`

#### Scenario: Navigate

- **WHEN** the user filters to "week" and runs the Week board command
- **THEN** the palette closes and the week board is shown

#### Scenario: Filter commands

- **WHEN** the user types "sett"
- **THEN** the Settings command is listed and unrelated commands are not

### Requirement: Create issue action

The system SHALL offer a "Create issue" command. Running it SHALL close the palette and open the New issue
dialog, scoped to the team being viewed when the current page belongs to one, with the same behavior as the
existing New button and `C` shortcut.

#### Scenario: Create from a team page

- **WHEN** the user is on the `TSK` team's list and runs Create issue
- **THEN** the palette closes and the New issue dialog opens with the `TSK` team selected

#### Scenario: Create from a global page

- **WHEN** the user is on All issues and runs Create issue
- **THEN** the palette closes and the New issue dialog opens with its default team

### Requirement: Theme actions

The system SHALL offer commands to switch the theme to Light, Dark or System. Running one SHALL apply and
persist that preference exactly as choosing it on the Settings page does, and close the palette. The
command for the preference currently in effect SHALL be marked as current.

#### Scenario: Switch to dark

- **WHEN** the user runs the Dark theme command
- **THEN** the app switches to the dark theme, the choice survives a reload, and the palette closes

#### Scenario: Current theme marked

- **WHEN** the stored preference is System and the palette lists the theme commands
- **THEN** the System command is marked as current and the other two are not

### Requirement: Coexists with existing shortcuts

The system SHALL keep the bare `C` shortcut and the New button working as before. Typing in the palette's
search field, including the letter `c`, SHALL NOT trigger any other shortcut.

#### Scenario: Typing c in the palette

- **WHEN** the palette is open and the user types "c"
- **THEN** the letter appears in the search field and the New issue dialog does not open

#### Scenario: Create shortcut unchanged

- **WHEN** the palette is closed and no text field has focus, and the user presses `C`
- **THEN** the New issue dialog opens

### Requirement: Legible in both themes

The palette SHALL follow the app's light and dark themes, so that its text, highlighted row and status icons
are legible in both.

#### Scenario: Both themes

- **WHEN** the palette is open in the light theme and again in the dark theme
- **THEN** the input, the group headings, the highlighted row and the status icons are clearly visible in each
