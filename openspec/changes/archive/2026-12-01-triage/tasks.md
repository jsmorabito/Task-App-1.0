# Tasks

## 1. Schema

- [x] 1.1 In `apps/server/src/db/schema.ts`, add `'triage'` to `state_type` (first), `teams.kind` (`'team' | 'intake'`, default `'team'`) with a partial unique index on `kind = 'intake'`, and `issues.triage_snoozed_until` / `triage_snoozed_at` (timestamptz, nullable). Run `pnpm db:generate`, check that the SQL has `ALTER TYPE … ADD VALUE` and no data changes, and confirm the API boots and applies it against the dev DB.
- [x] 1.2 Add `'triage'` to `listIssuesInput.stateType` and to every hard-coded state-type list (`STATE_TYPES`, web `STATE_TYPE_ORDER`, and the result of a grep for `'backlog', 'unstarted'`). Verify with `pnpm typecheck`.

## 2. Statuses and teams (server)

- [x] 2.1 `workflow-states.ts`: order triage first, exempt it from "one of every type", refuse a second triage status, and refuse any status edit on the intake team. Verify with new cases in `workflow-states.db.test.ts`.
- [x] 2.2 `teams.ts`: `resolveTeam()` with no ref picks the intake team when workspace triage is on, else the oldest `kind = 'team'`; `listTeams` and the tree functions skip the intake team; `setParent` refuses it on either side. Verify with `teams.db.test.ts` cases (default team, hidden from list, nesting refused).
- [x] 2.3 Move `OWN_SOURCES` to `services/sources.ts`, import it in `inbox.ts`, and verify the inbox behaves the same (`pnpm test`).

## 3. Triage service

- [x] 3.1 `services/triage.ts`: `enableTriage` / `disableTriage(teamId, replacementStateId)` (moves waiting issues through `updateIssueTx`). Verify with a db test: enabling twice is a no-op, and disabling moves issues and writes history.
- [x] 3.2 Entry rule in `createIssueTx` (`input.triage` flag in `createIssueInput`; own vs other source; an explicit status wins). Verify with a db test covering the webhook, mcp, user, `triage: true`, explicit status, and team-without-triage cases.
- [x] 3.3 Default exclusion in `listIssues` (`includeTriage` input), plus `triage` in `calendar.ts`'s excluded types. Verify with db tests: the team list hides triage, `stateType: 'triage'` returns only triage, and the feed omits it.
- [x] 3.4 `acceptIssue`, `declineIssue`, `snoozeIssue`, `unsnoozeIssue`. `updateIssueTx` clears the snooze columns when leaving triage. Each refuses non-triage issues. Verify with a db test per action, including the comment and the history source.
- [x] 3.5 Snooze visibility at read time (time passed, or newer history/comment). Verify with a db test: hidden before the time, back after a comment, and back after the time passes.
- [x] 3.6 Workspace triage: `enableWorkspaceTriage(key)` (create or reuse the intake team with Triage + Canceled), `disableWorkspaceTriage()` (refused while issues are waiting), and `routeIssue(ref, { teamKey, accept })` on `moveToTeam`. `moveToTeam` refuses an intake target, and `acceptIssue` on an unrouted issue requires a team. Verify with a db test: route into triage vs accept, the old `IN-n` resolves, disable then re-enable keeps the key and counter, and a move into intake is refused.
- [x] 3.7 `listTriage({ teamKey?, includeSnoozed? })` grouped by team in tree order with the intake team first, plus `triageCounts()`. Verify with a db test on group order and counts.

## 4. API, MCP and connectors

- [x] 4.1 tRPC `triage` router (`list`, `counts`, `accept`, `decline`, `snooze`, `unsnooze`, `route`, `enable`, `disable`, `workspace.enable`/`disable`/`get`). Verify with `pnpm typecheck`.
- [x] 4.2 Add `list_triage`, `accept_issue`, `decline_issue`, `snooze_issue` and `route_issue` to `TOOLS` (`write` set correctly), and document triage in `create_issue`'s and `list_issues`'s descriptions. Verify by calling them through `pnpm mcp` against a scratch DB.
- [x] 4.3 Obsidian connector: skip triage issues on upsert and write the note when the issue leaves triage. Verify with a connector test or a scratch-vault run: creating in triage writes no note, and accepting writes one.
- [x] 4.4 Generic webhook with no `teamKey` → intake team (falls out of 2.2). Verify by POSTing to a scratch server with workspace triage on and off.

## 5. Web

- [x] 5.1 Triage status icon in `Icons.tsx` (circle + two-way arrows), plus `pixelArt.ts` sprites for the status, the team nav icon (`ArrowRightLeft`) and the workspace nav icon (`Split`). Verify in the browser in Default, Console (shape alone tells it apart) and Humongous.
- [x] 5.2 `SHORTCUTS` entries (`1`, `2`, `3`, `h`, `r`, `g t`) in `SHORTCUT_GROUPS`, and update `docs/linear-shortcuts.md` to Bound. Verify that the `?` sheet lists them.
- [x] 5.3 `TriageBanner` on the issue page (desktop and `IssuePhoneView`), plus the Accept/Decline comment dialog, Snooze popover (reminder presets) and Route dialog (team picker + Triage/Accept). Keys are bound while the issue is in triage. Verify in the browser that each action moves the issue and the history shows it.
- [x] 5.4 `routes/TriagePage.tsx` for `/triage` and `/team/:key/triage`: Inbox-style split view, list navigation, section groups for the roll-up, "Show snoozed", empty state, and the selection advancing after an action. Verify in the browser with keyboard-only triage of three issues.
- [x] 5.5 Sidebar: the workspace "Triage" with a count (polls `triage.counts` every 60s, invalidated by the MutationCache) and a per-team "Triage" row. The phone Menu gets a Triage entry. Palette commands: "Go to triage" and "Team triage". Verify in the browser at desktop and phone widths.
- [x] 5.6 Settings → Workspace triage (key dialog, on/off with the refusal message), the team settings Triage switch (replacement-status picker when issues are waiting), and the create dialog's "No team" option plus `triage: true` from Triage pages. Verify in the browser end to end.

## 6. Docs and checks

- [x] 6.1 Update CLAUDE.md (a Triage section covering the intake team, entry rule, exclusion filter and snooze-at-read-time gotchas) and mention triage in the Not-built-yet list's follow-ups (`triage-rules`, `triage-suggestions`). Verify by reading it for accuracy against the code.
- [x] 6.2 Run `pnpm typecheck` and `pnpm test` (with `TEST_DATABASE_URL` set for the db tests) and confirm both pass.
