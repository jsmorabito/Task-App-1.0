# Proposal: Triage

## Why

Issues that the owner didn't write go straight into a team's Backlog. That includes issues from webhooks, connectors, and Claude over MCP or the HTTP connector. They mix with planned work, and nothing asks for a decision on them. Linear solves this with **Triage**, a per-team holding queue in front of the workflow where each incoming issue is accepted, declined, marked as a duplicate, or snoozed. Task App is about to get more intake (the Mail, News and Trainer connectors), and many of those issues won't know their team. So we also want a **workspace triage** above the team triages: one queue for unrouted issues, plus a single page that shows every team's triage.

## What Changes

- **New status type `triage`.** It is ordered before `backlog`, and it is optional per team: unlike the other five types, a team doesn't have to keep a triage status.
- **Per-team "Triage" toggle** in team settings. Turning it on creates a "Triage" status and a Triage entry under the team in the sidebar. Turning it off asks where the issues in triage should go, then removes the status.
- **Issues enter triage by source, not by team membership** (Task App has one user):
  - Issues created by a non-own source go to the team's triage when that team has triage on: MCP, webhooks and connectors.
  - So does an issue created from inside a Triage view.
  - Issues the owner creates, including through agent-chat, Obsidian and recurring issues, keep today's default status.
  - An explicit status always wins.
- **Triage actions** work on the issue page, on triage list rows and over MCP:
  - **Accept (`1`):** moves the issue to the team's default status, with an optional comment.
  - **Decline (`2`):** moves it to the team's first canceled status, with an optional comment.
  - **Mark as duplicate (`3`, or `M M` as today):** uses the existing duplicate relation.
  - **Snooze (`H`):** hides the issue from triage until a chosen time or until new activity on it, whichever comes first. The presets and time parser come from reminders.
- **Workspace triage:**
  - **Built-in intake team.** It is an ordinary team row flagged `kind = 'intake'`. It is created when the owner turns workspace triage on in Settings, with a key they choose (suggested: `IN`).
  - **Its issues are unrouted.** Issues created without a team land in its triage while it exists. Today those go to the oldest team.
  - **Route to team…** moves an issue to another team with the existing team-move logic: the issue gets a new number, the old identifier keeps resolving, and labels carry over. The owner chooses whether the issue lands in that team's triage or is accepted straight into its workflow.
  - **The `/triage` page** shows an Unrouted section, then each triage-enabled team's queue grouped by team, with the same keyboard actions. Its keyboard shortcut is `G then T`.
  - **The intake team is kept out of the normal team UI.** It isn't listed under Teams in the sidebar, can't be nested or be a parent, can't turn its triage off, and can't be the default team for new issues.
- **Triage issues are excluded by default** from issue lists, the week board, Upcoming, the calendar feed, the command palette's issue search, Obsidian sync, and `list_issues`, as in Linear. An explicit `stateType: 'triage'` filter or `includeTriage` returns them.
- **Icons:**
  - The triage status icon is a circle with two-way arrows, a distinct shape for the Console theme. On the sidebar, the team triage entry uses lucide `ArrowRightLeft` and workspace triage uses lucide `Split`.
  - The Humongous theme gets pixel sprites for all of them.
- **MCP:** new tools `accept_issue`, `decline_issue`, `snooze_issue` and `route_issue`, plus `list_triage`. `create_issue` follows the entry rules above.

## Non-goals

- **Triage rules** (ordered conditions that set team, labels, priority or assignee on entry, workspace rules first and then the target team's rules). Planned as a follow-up change, `triage-rules`.
- **Triage suggestions from a local LLM** (suggested team, labels and likely duplicates, in the spirit of Linear's Triage Intelligence). Planned as a follow-up change, `triage-suggestions`, after `triage-rules`. This change only keeps the room for them: the issue page has a slot for suggestions.
- **Triage responsibility and rotations.** Task App has one user.
- **Requiring a priority before an issue can leave triage.** It can be added later as a team setting.
- **Sending triage arrivals to the Inbox.** Triage is the queue for those issues; the Inbox keeps its current rules (see design.md).
- **Syncing triage issues to Obsidian.** An issue gets a note once it is accepted or routed into a team's workflow.

## Capabilities

### New Capabilities

- `triage`: per-team triage. Covers the status type, the toggle, entry rules, the accept, decline, duplicate and snooze actions, exclusion from normal views, the web UI and MCP.
- `workspace-triage`: the intake team. Covers turning workspace triage on and off, unrouted entry, Route to team, and the `/triage` page that rolls up every team's triage.

### Modified Capabilities

- `calendar-feed`: issues in a status of type `triage` are left out of the feed, like completed and canceled ones.
- `sub-teams`: the intake team can't be nested under a team or be a parent, and it isn't listed in the team hierarchy.

## Impact

- **Schema changes:**
  - `state_type` enum: `+ 'triage'`.
  - `teams.kind` (`'team' | 'intake'`, default `'team'`), with at most one intake team.
  - `issues.triage_snoozed_until` and `issues.triage_snoozed_at`.
  - One Drizzle migration.
- **Server:**
  - `services/teams.ts`: default team, toggle, intake team, `resolveState` default.
  - `services/workflow-states.ts`: type order, and an exemption from "at least one of every type".
  - `services/issues.ts`: entry rules, list exclusion, route.
  - New `services/triage.ts` for the actions, snooze and the roll-up query.
  - `services/calendar.ts`, `schemas.ts`, `tools.ts` and the tRPC routers.
- **Connectors:**
  - The generic webhook and `upsertFromExternal` follow the entry rules.
  - The Obsidian connector skips triage issues, which it gets for free from the `listIssues` exclusion and an event check.
- **Web:**
  - New `routes/TriagePage.tsx`, used for both the team and workspace views.
  - Team settings toggle, Settings → Workspace triage, sidebar entries, a triage banner and actions on the issue page.
  - Status icon and sprites, `SHORTCUTS` entries, and palette commands.
- **Front doors:** web UI, MCP and connectors are all affected. Agent-chat gets the new tools for free through `TOOLS`.
