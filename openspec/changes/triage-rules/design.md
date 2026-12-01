# Design: Triage rules

## Context

See proposal.md for the motivation. These parts of the current code shape the design:

- **Entering triage happens in two places.**
  - `createIssueTx` picks the triage status through `initialState()`.
  - `updateIssueTx` sets a triage status when a status is picked by hand, or through `moveToTeam()` / `routeTx` (a route into a team's triage).
- **Both writers already snapshot and diff.** They snapshot the issue and `recordChanges()` diffs it after, inside the transaction. So any write that goes through `updateIssueTx` with a `source` is recorded in the history and announced (`notifyIssue`), with no extra bookkeeping.
- **The workspace triage is the intake team**, an ordinary `teams` row (`kind = 'intake'`) that is kept while turned off.
- **Labels resolve by name** through `labelIdsFor` (the team's chain, copying another team's label when needed). Team moves map label names the same way.
- **`OWN_SOURCES` (`services/sources.ts`) keeps own-source activity out of the Inbox.**

## Goals / Non-Goals

**Goals:**

- One place runs rules, inside the transaction that put the issue in triage, so no queue ever shows an issue before its rules ran, and no front door can skip them.
- Rule writes reuse `updateIssueTx`, so history, events, label resolution and team-move logic come for free.
- The matching and planning are pure functions, unit-tested without a database.

**Non-Goals:**

- A general automation engine (status-change triggers, schedules). The trigger is only "entered triage".
- Showing what a rule *would* do to issues already waiting (a dry run). It is cheap to add later, because planning is pure.

## Decisions

### 1. One table, rules attached to a team row

`triage_rules` has these columns:

- `id`;
- `team_id` (FK `teams`, cascade);
- `position` (int);
- `name`;
- `enabled` (bool);
- `conditions` (jsonb);
- `actions` (jsonb);
- `last_conflict` (jsonb, nullable);
- `created_at` and `updated_at`.

The workspace's rules hang off the intake team's row. That row exists whenever workspace triage has ever been on, and it is kept while off, so the "kept across off/on" requirement needs nothing extra. Deleting a team cascades its rules.

_Alternative considered:_ a nullable `team_id` meaning "workspace". Rejected: it adds a second kind of scope to every query, and there's no workspace row to cascade from.

`position` is renumbered 1..n on every reorder, like `reorderMilestones()`. The input is the queue's full id list.

### 2. Conditions and actions are typed JSON, validated by one zod schema

The schema lives in `services/schemas.ts`, shared by tRPC and MCP.

```ts
type Condition =
  | { field: 'source'; anyOf: string[] }                       // 'mcp', 'agent-chat', 'generic', 'user', connector ids
  | { field: 'text'; in: 'title' | 'description' | 'either'; anyOf: string[] }  // case-insensitive substring
  | { field: 'labels'; op: 'any' | 'none'; anyOf: string[] }   // label names
  | { field: 'priority'; anyOf: (0 | 1 | 2 | 3 | 4)[] };

type Action =
  | { type: 'route'; teamId: string }
  | { type: 'addLabels'; names: string[] }
  | { type: 'priority'; value: 0 | 1 | 2 | 3 | 4 }
  | { type: 'assignee'; assigneeId: string | null }
  | { type: 'project'; projectId: string | null }
  | { type: 'accept'; stateId?: string };                       // default: the team's default status
```

- **References are stored by id** (team, project, assignee, status), so a rename doesn't break a rule.
- **Labels are stored by name,** because they resolve per team. The same name means the destination team's label after a route, exactly like a team move.
- **The front doors speak names:** the web uses pickers; MCP takes names and the service resolves them on save.
- **Save-time checks:**
  - the route target is a regular team (not the intake team, not the rule's own team);
  - an `accept.stateId` belongs to the rule's team and is not of type triage;
  - a workspace rule's `accept` comes with a `route`, since there is no default status in the intake team;
  - there is at least one action, and the project is live.

The "source" an issue is matched on is **the source of its `created` history row**, i.e. who created it, not who moved it into triage. Issues from before the history table have no such row and count as `user`. One indexed lookup per run.

### 3. Pure planning, then applying through `updateIssueTx`

`services/triage-rules-match.ts` is pure and unit-tested:

- `matches(rule, facts)` returns whether a rule matches. `facts` is `{ source, title, description, labels, priority }`.
- `plan(rules, facts)` walks the rules in order and returns:
  - the merged patch, built as follows:
    - labels are unioned;
    - priority, assignee, project and status are taken first-wins;
    - a route stops the walk;
  - the route, if any;
  - a list of conflicts `{ ruleId, field, kept, skipped }`.

`services/triage-rules.ts` holds `runTriageRules(tx, issueId, run)`:

1. Load the issue's team and its enabled rules (ordered), and the issue's facts.
2. Call `plan()`.
3. Apply the patch through `updateIssueTx(tx, issueId, patch, 'triage-rule', run)`. The patch covers labels (merged with the current ones), priority, assignee, project, and the accept status if there is one.
4. If there is a route, call `routeTx`'s logic. It goes into the destination's triage unless accepted, which is in turn an `updateIssueTx` with `source = 'triage-rule'`.
5. Write `last_conflict` for the rules that conflicted. Clear it for the rules that matched cleanly.

**Order within one queue:** the property actions apply first, in the issue's current team, and then the route. A workspace rule's labels resolve in the intake team that way. They are then mapped by name into the destination by the move, which is the existing move behavior, so nothing special is needed.

_Alternative considered:_ apply each rule's actions as it matches. Rejected: it gives one history row per rule per field (the burst coalescing would hide some of them) and makes first-wins harder to see.

### 4. Hooking and chaining: a run context passed through the writers

`createIssueTx` and `updateIssueTx` take an optional internal last parameter, `run?: RuleRun` (`{ visited: Set<teamId> }`). This is not part of the tRPC/MCP input.

- **Where the hooks fire:**
  - At the end of `createIssueTx`: if `state.type === 'triage'`, call `runTriageRules(tx, id, { visited: new Set() })`.
  - At the end of `updateIssueTx`: if the issue is now in a triage status and was not before, or it changed team and is in triage, call `runTriageRules(tx, id, run ?? { visited: new Set() })`.
- **Hops:** `runTriageRules` adds the issue's team to `visited` first. If the team is already there, it records a "cycle" conflict on the routing rule and stops. A route therefore reaches the destination team's rules through the ordinary hook, carrying the same `run`. That is the chaining, with no special path.
- **Things that don't trigger rules:**
  - A rule's own non-route writes don't re-trigger: the issue was already in triage before them, and an accept leaves triage.
  - A connector re-sync never sets the status (`upsertFromExternal`'s re-sync branch), so it never triggers.
  - Snooze doesn't go through `updateIssueTx`.

This covers every front door (web, MCP, agent chat, connectors, the routing UI and `route_issue`), because they all create or move issues through these two writers.

### 5. `triage-rule` is an own source

`triage-rule` joins `OWN_SOURCES`: the rules are the owner's configuration acting for them. This also keeps `initialState()`'s entry rule unaffected. Rules run only after entry, and an `updateIssueTx` never re-evaluates entry.

The web's `actorName('triage-rule')` is "Triage rule". The Humongous avatar is the connector plug.

The burst coalescing in `recordChanges` (same field, same source, 5 minutes) does not merge two different issues. On one issue, two rule runs within 5 minutes on the same field coalesce, like any source.

### 6. Web

- `components/TriageRules.tsx` takes a `teamId`. It is used in `TeamSettingsPage` (shown while triage is on) and in `SettingsPage`, under Workspace triage (the intake team's id, shown while it's on).
- **The list** is sortable with `@dnd-kit/sortable`; drops are queued like milestone reorders. Each row has:
  - a grip;
  - an on/off switch;
  - the name;
  - a summary line ("Source is Claude · title contains invoice → Route to Tenant Association, label Bills"), built by a pure `describeRule()` that is unit-tested on the web side;
  - a conflict line when `last_conflict` is set ("Skipped priority Low on TSK-41: an earlier rule set High").
- **The editor** is a `Dialog`, with:
  - a name field;
  - condition rows: a field picker, then a value editor per field. Source is a multi-select of known sources (You, Claude, Agent, Generic webhook, each registered connector), text is a token input, labels use `LabelPicker` with `scope`, priority is a multi-select;
  - action rows built from the existing pickers (`PickerField` for team, project and status; `AssigneePicker`; `LabelPicker`; the priority picker).

  It saves with ⌘Enter. Deleting asks first (`ConfirmDialog`).
- New UI follows the token, density and `desk:`/`phone:` rules. Phones get the same list with the grip always visible.

### 7. tRPC and MCP

- **tRPC** `triageRule`: `list({ teamId })`, `create`, `update`, `reorder({ teamId, ids })`, `delete`.
- **MCP** (in `TOOLS`):
  - `list_triage_rules({ team? })`, where an omitted team means the workspace's list;
  - `create_triage_rule`;
  - `update_triage_rule({ id, …, enabled? })`;
  - `reorder_triage_rules`.

  The tools take names (team key, status name, project name, assignee name) and resolve them on save. Assignee names follow `resolveAssignee`, but are **not** auto-created from a rule: an unknown name is an error, because a typo would quietly make an agent. There is no delete tool.

## Risks / Trade-offs

- **[Risk] A rule silently swallows issues** (for example "accept everything from mcp"). → Mitigation: every change is in the timeline as "Triage rule", and the Inbox still shows the creation (the creator's source is not own). The rules list makes the rule visible.
- **[Risk] A deleted label, project, assignee or team inside a rule.**
  - Team, project and assignee are referenced by id. At run time a missing one is skipped and recorded as a conflict ("route target no longer exists").
  - Label names that no longer exist are created by `labelIdsFor` in the issue's team, the same as typing a new label name. Acceptable, and it matches the web's label picker.
- **[Trade-off] Matching on the creator's source**, not on the latest writer. Routing by hand into a team doesn't make the issue "from the owner", which is what a "source is generic" rule wants.
- **[Risk] Per-issue cost** at creation: one rules query per queue visited (at most a handful) plus the writes. Triage volume is small.
- **[Risk] A long chain hides why an issue landed somewhere.** → Mitigation: the `team` history rows show each hop, by Triage rule.

## Migration Plan

- One Drizzle migration creates `triage_rules`, with an index on `(team_id, position)`. No backfill: no rules exist, so behavior is unchanged until the owner adds one.
- **Rollback:** delete the rules, or turn them off, and revert. The table can stay.

## Open Questions

- Whether a rule should be able to snooze (Linear can't). Left out for now.
- Whether to offer "Run on waiting issues" when a rule is saved. Deferred, since the pure planner makes it a small follow-up.
