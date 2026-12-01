# Design: Triage

## Context

See proposal.md for the motivation. The current code that shapes this design:

- **Every issue needs a team.** The identifier (`team.key` + per-team counter), the status (`workflow_states.team_id`) and the labels (team-scoped) all come from the team.
- **`resolveTeam()` with no team picks the oldest team.** This applies to MCP, the generic webhook, and connectors. `resolveState()` with no status picks the team's first `backlog` status.
- **`moveToTeam()` already does most of routing:** a new number, a status of the same name or type, labels by name, and a `team` history row that keeps the old identifier resolving.
- **Status types are a closed pgEnum.** `workflow-states.ts` keeps `position` grouped by type in `STATE_TYPES` order and insists every team keeps one status of each type.
- **The Inbox is derived from `source`** (`OWN_SOURCES` in `inbox.ts`). That is the same signal this change uses for entry into triage.
- **Reminders show a model that needs no scheduler:** a due time is compared with `now()` at read time.

## Goals / Non-Goals

**Goals:**

- One rule decides entry into triage, in the service layer, so tRPC, MCP, agent-chat and connectors all behave the same.
- Workspace triage reuses team-move logic instead of a second issue lifecycle.
- No background jobs: snooze wakes at read time.

**Non-Goals:**

- Rules and LLM suggestions (the follow-up changes `triage-rules` and `triage-suggestions`).
- A push channel to the browser. Counts poll like the Inbox does.

## Decisions

### 1. Triage is a status type, and "on" means "has a triage status"

Add `'triage'` to `state_type`, first in `STATE_TYPES`. A team's triage is on exactly when it has a status of that type, so there is no separate flag to keep in sync. `workflow-states.ts` exempts `triage` from "at least one of every type" and refuses a second one. The toggle is `enableTriage(teamId)` / `disableTriage(teamId, replacementStateId)` in `services/triage.ts`. Disabling moves the waiting issues through `updateIssueTx`, so history and events fire.

_Alternative considered:_ a `teams.triage_enabled` boolean plus an ordinary status. Rejected because the boolean and the status could drift apart, and every "is it in triage" check would need two lookups.

### 2. Workspace triage uses an intake team, not a nullable `issues.team_id`

Add `teams.kind` (`'team' | 'intake'`, default `'team'`), with a partial unique index allowing one `intake` row. The intake team has the statuses Triage and Canceled, created by `enableWorkspaceTriage(key)`. "Workspace triage on" means the intake team exists and has its Triage status. Turning it off deletes that status (allowed only when no issue is waiting) and keeps the row, so declined issues keep resolving and the key and counter carry over when it is turned on again.

_Alternatives considered:_

- **Nullable `team_id`.** Rejected because identifiers, statuses, labels, Obsidian file names and `resolveIssueId` would all need a teamless branch.
- **A purely virtual roll-up with no unrouted queue.** Rejected because it doesn't solve "issues arrive without a team", which is the reason for the feature.

Exclusions follow from `kind`:

- `resolveTeam()` with no ref picks the intake team when workspace triage is on, else the oldest `kind = 'team'` row.
- `listTeams()` and the tree functions filter `kind = 'team'`.
- `setParent` refuses the intake team on either side.
- `moveToTeam` refuses an intake target.
- `workflow-states.ts` refuses edits to the intake team's statuses.

An explicit `teamKey: 'IN'` still resolves, for `list_triage({ team: 'IN' })` and identifiers.

### 3. Entry rule in `createIssueTx`

When no `stateId` or `state` is given, `createIssueTx` uses the team's triage status if one exists **and** either the source is not an own source or `input.triage === true`. The web sets that flag when creating from a Triage view. Otherwise it uses the default status as today.

`OWN_SOURCES` moves from `inbox.ts` to a shared `services/sources.ts`, so the Inbox and triage can't disagree. It covers `user`, `obsidian`, `recurring` and `agent-chat`. `upsertFromExternal` creates through the same path, and its re-sync branch never touches the status. Same-team updates don't move issues into triage.

### 4. Exclusion is a default filter in `listIssues`

`listIssues` adds "state type ≠ triage" unless `filter.stateType === 'triage'` or `filter.includeTriage`. That one change covers:

- the web lists, week board, Upcoming and palette (all through `issue.list`);
- MCP `list_issues`;
- connectors' `ctx.issues.list`.

`listNextActions` already selects only `unstarted` and `started`. `calendar.ts` adds `triage` to its `notInArray`. The Obsidian connector also checks the state type on `upsert` events: a triage issue writes no note, and leaving triage arrives as an ordinary upsert that creates the note. A declined issue gets a note like any other canceled issue: the full scan writes one for every issue outside triage, so special-casing declines would only hold until the next scan.

### 5. Snooze is two columns, evaluated at read time

The columns are `issues.triage_snoozed_until` and `triage_snoozed_at`. An issue is hidden from the queue when `snoozed_until > now()` and no `issue_history` or `comments` row has `created_at > snoozed_at`. Snoozing writes no history row (like reminders), so the snooze can't wake itself.

`updateIssueTx` clears both columns whenever the status leaves the triage type. The web reuses `parseReminder` and the reminder presets for the time picker.

_Alternative considered:_ reuse `issue_reminders`. Rejected because a reminder lands the issue in the Inbox and is per-issue rather than per-triage-stay, so the two would interfere.

### 6. Actions in `services/triage.ts`

The service functions are `acceptIssue(ref, { comment?, teamKey? }, source)`, `declineIssue(ref, { comment? }, source)`, `snoozeIssue(ref, until)`, `unsnoozeIssue(ref)` and `routeIssue(ref, { teamKey, accept }, source)`. Each runs in one transaction on top of `updateIssueTx`, `moveToTeam` and comment insertion.

They refuse an issue that is not in triage. `acceptIssue` on an unrouted issue requires `teamKey` and is `routeIssue({ accept: true })`. Duplicate stays `addRelation({ kind: 'duplicateOf' })`, which already cancels the issue through `updateIssueTx`.

`listTriage({ teamKey?, includeSnoozed? })` returns rows grouped by team in tree order (intake first) plus counts. `triageCounts()` feeds the sidebar. The tRPC `triage` router and MCP tools are thin wrappers, and the tools go in `TOOLS` so agent-chat gets them too.

### 7. Inbox unchanged

An issue Claude creates still appears in the Inbox and in triage. The two answer different questions: the Inbox says what happened, and triage holds what needs a decision. Suppressing one would hide activity the owner may want. If the duplication proves noisy, a later change can drop `created` events for issues created in triage from the Inbox. That is one condition in `listInbox`.

### 8. Web

`routes/TriagePage.tsx` serves both `/triage` (workspace roll-up) and `/team/:key/triage`, built like `InboxPage`:

- a split view with `IssueDetailPage` on desktop, keyed by tab id;
- `useListNavigation` with `onKeySelect`;
- for the roll-up, sections are groups.

The bindings are `SHORTCUTS.triageAccept` (`1`), `triageDecline` (`2`), `triageDuplicate` (`3`), `triageSnooze` (`h`), `triageRoute` (`r`) and `goTriage` (`g t`). They are also bound on the issue page while the issue is in triage. `h` doesn't collide: board-mode `h` only applies on boards, and Remind is `shift+h`.

The pieces of UI:

- **Issue page:** a `TriageBanner` (Accept / Decline / Duplicate / Snooze, plus Route for unrouted issues) above the body, with room for suggestions later.
- **Accept and Decline:** a small dialog with an optional comment, focused for ⌘Enter.
- **Route:** a team picker (regular teams only) plus a Triage / Accept segmented choice. Triage is disabled when the target team has triage off.
- **Sidebar:** "Triage" with a count in the top group (lucide `Split`), and "Triage" under each enabled team (lucide `ArrowRightLeft`).
- **Settings:** Workspace triage, with a key dialog.
- **Team settings:** a Triage switch, with a replacement-status picker when turning it off.
- **Create dialog:** a "No team" team option while workspace triage is on.
- **Status icon:** `Icons.tsx` gets the triage status (circle plus two-way arrows), and `pixelArt.ts` gets sprites for the status and both nav icons.
- **Lists:** `meta.ts` `STATE_TYPE_ORDER` gets `triage` first.

The sidebar count polls `triage.counts` every 60 seconds and is invalidated by every mutation through the `MutationCache` hook, like favorites.

## Risks / Trade-offs

- **[Risk] Code that assumes "every team has every type" or iterates `STATE_TYPES`.** → Mitigation: grep every use of `STATE_TYPES` and `STATE_TYPE_ORDER` and each explicit list of types. Add `triage` to `listIssuesInput.stateType`. `workflow-states.db.test.ts` covers the exemption.
- **[Risk] Explicit team keys still reach the intake team.** Hiding it from `listTeams` doesn't stop a stray `teamKey: 'IN'` on `update_issue`. → Mitigation: `moveToTeam` refuses an intake target, which is tested.
- **[Risk] An issue disappears from lists the moment Claude creates it**, which surprises an owner used to seeing it in Backlog. → Mitigation: triage is opt-in per team, the sidebar count makes the queue visible, and the "Issue created" flow for the owner never lands in triage.
- **[Trade-off] Wake-on-activity is a correlated subquery per snoozed issue.** Triage queues are small, and the read is limited to triage-type issues, so it's acceptable. An index on `issue_history (issue_id, created_at)` already exists for the timeline.
- **[Risk] Adding a value to a pgEnum can't run inside a transaction on older Postgres.** → Mitigation: drizzle-kit emits `ALTER TYPE … ADD VALUE` as its own statement, and Postgres 17 (our image) and Supabase allow it in a transaction as long as the new value isn't used in that same transaction. Check the generated SQL.

## Migration Plan

- **One Drizzle migration:**
  - add the enum value;
  - add `teams.kind` with its default and a partial unique index;
  - add the two snooze columns.
- **No data backfill:** every existing team starts with triage off, and there is no intake team. Behavior is unchanged until the owner turns something on.
- **Rollback:** turn triage off on every team and the workspace (which moves issues out), then revert. The enum value can stay; it's harmless.

## Open Questions

- Whether to drop Inbox `created` events for issues created in triage (Decision 7). Deferrable, because it is one filter.
- The intake team's default key suggestion (`IN` vs `INB`). It's cosmetic, since the owner chooses it in the dialog.
