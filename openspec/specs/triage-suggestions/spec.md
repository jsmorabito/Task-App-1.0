# triage-suggestions Specification

## Purpose
Helps the owner triage faster. A language model suggests the team for an unrouted issue, labels to add, and likely duplicates, each with a reason. The owner applies each suggestion with one click; nothing is applied automatically.

## Requirements

### Requirement: What is suggested

For an issue in a triage status, the system SHALL be able to suggest:

- **a team**: only for an unrouted issue (in the workspace triage), and only a regular team;
- **labels**: up to three, chosen only from the labels the issue's team (or, when a team is suggested, that team) can use, and never one the issue already has;
- **duplicates**: up to three open, non-trashed issues the new issue likely repeats.

Each suggestion SHALL carry a short reason. A name the model returns that doesn't match a real team, label or issue SHALL be dropped, never created. An issue outside triage SHALL get no suggestions.

#### Scenario: Unrouted issue

- **WHEN** an unrouted issue "Ask landlord about the leak" is shown, and a team named Tenant Association exists
- **THEN** a suggested team may be Tenant Association, with a reason

#### Scenario: Invented label

- **WHEN** the model suggests a label "plumbing" that no candidate team has
- **THEN** that label is not suggested, and no label is created

#### Scenario: Not in triage

- **WHEN** suggestions are requested for an issue in Todo
- **THEN** none are returned

### Requirement: When suggestions are computed

Suggestions SHALL be computed the first time an issue in triage is shown on the issue page or in a Triage page's preview, and SHALL be cached. They SHALL be recomputed only when the issue's title, description or team has changed since they were computed. Showing the issue SHALL NOT wait for them: the banner SHALL show a loading state and fill in when they arrive. Two views of one issue at once SHALL NOT start two model calls.

#### Scenario: Cached

- **WHEN** the owner opens a triage issue twice without changing it
- **THEN** the model is called once

#### Scenario: Edited

- **WHEN** the owner rewrites the description of a triage issue and opens it again
- **THEN** its suggestions are computed again

### Requirement: Availability

Suggestions SHALL be available only when a model is configured for the agent chat and `TRIAGE_SUGGESTIONS` is not `off`. When they are unavailable, the banner SHALL show no suggestions section and SHALL NOT show an error. When the model fails or times out, the banner SHALL say suggestions couldn't be made and offer a retry, and the triage actions SHALL keep working.

#### Scenario: No model

- **WHEN** no model is configured
- **THEN** the triage banner shows only the triage actions

#### Scenario: Model down

- **WHEN** the local model server is not running
- **THEN** the banner says suggestions couldn't be made, with a retry, and Accept still works

### Requirement: Applying a suggestion

Each suggestion SHALL be applied with one click, through the existing operations, and be recorded in the history as the owner's change:

- a team: routes the issue into that team's triage (or its default status when the team has triage off);
- a label: adds it. On an unrouted issue, it also moves the issue to the suggested team (into that team's triage, like a route), so the label belongs to a real team. An unrouted issue with no team suggestion gets no label suggestions;
- a duplicate: marks the issue as a duplicate of that issue, which cancels it.

After the click, an applied suggestion SHALL disappear, and so SHALL any that no longer apply (for example, labels already on the issue). Dismissing SHALL hide the issue's current suggestions until they are recomputed.

#### Scenario: Apply a label

- **WHEN** the owner clicks "+ Idea" on MUS-3's banner
- **THEN** MUS-3 has the Idea label, the timeline shows the owner added it, and the chip is gone

#### Scenario: Apply a duplicate

- **WHEN** the owner clicks "Duplicate of MUS-4?"
- **THEN** MUS-3 is canceled with a duplicate relation to MUS-4, and leaves triage

### Requirement: Suggestions over MCP

The MCP server and the agent chat SHALL offer `get_triage_suggestions(ref)`. It SHALL return the same suggestions the banner shows (team key, label names, duplicate identifiers, each with its reason), computing them if needed, or say why none are available. Applying them SHALL use the existing tools.

#### Scenario: Claude reads suggestions

- **WHEN** Claude calls `get_triage_suggestions` for IN-7
- **THEN** it gets the suggested team, labels and duplicates with reasons, or a reason why there are none

### Requirement: Privacy

The issue text, team names, label names and descriptions, candidate issues' titles and, for an unrouted issue, up to five recent issue titles per team (as examples of what each team holds) SHALL be sent only to the configured model. Nothing SHALL be sent when suggestions are unavailable. The suggestion request SHALL NOT include comments, other issues' descriptions, or anything outside the workspace.

#### Scenario: Off

- **WHEN** `TRIAGE_SUGGESTIONS=off`
- **THEN** no request is made to any model for triage issues
