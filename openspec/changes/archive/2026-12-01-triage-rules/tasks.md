# Tasks

## 1. Schema

- [x] 1.1 Add the `triage_rules` table to `apps/server/src/db/schema.ts`:
  - `id`;
  - `team_id` (FK `teams`, on delete cascade);
  - `position`, `name`, `enabled` (default true);
  - `conditions` and `actions` (jsonb);
  - `last_conflict` (jsonb, nullable);
  - `created_at` and `updated_at`;
  - an index on `(team_id, position)`.

  Run `pnpm db:generate`. Verify the generated SQL only creates the table and index, and that `pnpm db:push` applies on a scratch DB.

## 2. Pure matching and planning

- [x] 2.1 Add the condition and action zod schemas, plus the rule create/update/reorder inputs, to `services/schemas.ts`. Verify with a unit test that invalid shapes are rejected: an empty action list, an unknown field, and a priority outside 0–4.
- [x] 2.2 Write `services/triage-rules-match.ts`: `matches(rule, facts)` and `plan(rules, facts)`. Facts are source, title, description, labels and priority; the result is a merged patch, a route and a list of conflicts. Verify with `triage-rules-match.test.ts`, covering:
  - all-of conditions with any-of values;
  - text in the title, the description or either, case-insensitive;
  - labels `any` / `none`;
  - a rule with no conditions;
  - labels unioned across rules;
  - first-wins on priority, assignee, project and status, with the conflicts listed;
  - a route ending the walk;
  - disabled rules skipped.

## 3. Service and hooks

- [x] 3.1 Add `triage-rule` to `OWN_SOURCES` in `services/sources.ts`. Verify the inbox test still passes, and that a rule-made change doesn't show up in `listInbox`.
- [x] 3.2 Write the CRUD in `services/triage-rules.ts`: `listRules(teamId)`, `createRule`, `updateRule`, `reorderRules(teamId, ids)` (renumber 1..n) and `deleteRule`.
  - Resolve names to ids for MCP input.
  - Validate on save:
    - the route target is a regular team other than the rule's own team;
    - the accept status belongs to the team and isn't of type triage;
    - a workspace accept comes with a route;
    - the project is live;
    - the assignee exists and is never auto-created.

  Verify in `triage-rules.db.test.ts`.
- [x] 3.3 Write `runTriageRules(tx, issueId, run)`:
  1. Load the facts; the source comes from the `created` history row, else `user`.
  2. Plan.
  3. Apply the patch through `updateIssueTx(..., 'triage-rule', run)`.
  4. Then route: into the destination's triage, or accepted.
  5. Write and clear `last_conflict`.

  Guard against cycles with `run.visited`, recording the cycle as a conflict. A route target, project or assignee that no longer exists is skipped as a conflict. Verify in `triage-rules.db.test.ts`.
- [x] 3.4 Thread an optional internal `run` parameter through `createIssueTx` and `updateIssueTx` in `services/issues.ts`, and call `runTriageRules` when:
  - an issue is created in a triage status;
  - an issue enters a triage status it wasn't in before (status change, or a team move or route into a triage status).

  Never on other edits. Verify in `triage-rules.db.test.ts` with these cases:
  - a webhook issue labeled on arrival;
  - a retitle of a triage issue runs nothing;
  - an issue set back to Triage runs the rules;
  - a workspace rule routes into Music, whose rule labels it (chaining);
  - ENG → OPS → ENG stops in OPS with a cycle conflict;
  - an accept rule takes the issue out of the queue;
  - the timeline rows have source `triage-rule`.

## 4. tRPC and MCP

- [x] 4.1 Add the tRPC `triageRule` router (`list`, `create`, `update`, `reorder`, `delete`) and register it in `trpc/index.ts`. Verify with `pnpm typecheck`.
- [x] 4.2 Add `list_triage_rules`, `create_triage_rule`, `update_triage_rule` and `reorder_triage_rules` to `TOOLS` in `tools.ts`. They take team, status, project, assignee and label names, and there is no delete tool. Verify by calling each against a scratch DB: create a SHOP rule "source is mcp → accept", then `create_issue` for SHOP lands in its default status.

## 5. Web

- [x] 5.1 Make `actorName('triage-rule')` return "Triage rule" in `IssueActivity.tsx`, with the connector pixel avatar. Verify that the timeline of a rule-touched issue reads "Triage rule".
- [x] 5.2 Write a pure `describeRule()` (`lib/triageRules.ts`) for the one-line summary and the conflict line. Verify with a unit test.
- [x] 5.3 Build `components/TriageRules.tsx`:
  - the sortable list (`@dnd-kit/sortable`, queued drops like milestone reorders), with a grip, an on/off switch, the name, the summary and the conflict line;
  - the editor `Dialog`, with condition and action rows built from the existing pickers (`PickerField`, `LabelPicker` with `scope`, `AssigneePicker`, priority), saving with ⌘Enter;
  - a delete behind `ConfirmDialog`.

  Use tokens only, the density grid, and `desk:`/`phone:`. Verify in the browser against a scratch API and DB: add, edit, reorder, turn off and delete a rule.
- [x] 5.4 Mount `TriageRules` in `TeamSettingsPage` (while the team's triage is on) and under Workspace triage in `SettingsPage` (the intake team, while workspace triage is on). Verify in the browser that both lists appear and disappear with their toggles, and that the rules survive off/on.

## 6. Docs and verification

- [x] 6.1 Add a triage rules paragraph to CLAUDE.md's Triage section. It should cover the table, the hook points, the `run` context, first-wins merging, `triage-rule` as an own source, and the no-delete MCP tools. Verify by reading it back against the code.
- [x] 6.2 Run `pnpm typecheck` and `pnpm test` (with `TEST_DATABASE_URL` pointed at a scratch DB for the `*.db.test.ts` files). Verify that all pass.
- [x] 6.3 End to end, against a scratch API, DB and vault:
  1. Turn on workspace triage and Music triage.
  2. Add the workspace rule "title contains song → route to Music" and the Music rule "→ label Idea".
  3. Create "Song idea" over the generic webhook.

  Verify that it is in Music's triage labeled Idea, that the timeline shows the hops by Triage rule, and that Obsidian writes no note until it is accepted.
