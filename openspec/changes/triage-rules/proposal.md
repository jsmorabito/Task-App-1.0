# Proposal: Triage rules

## Why

Triage holds what Claude, webhooks and connectors create until the owner decides on each issue. Many of those decisions repeat: a Sentry webhook always belongs to Software, anything titled "invoice" goes to Tenant Association, Claude's grocery items go to Shopping and can skip triage. Linear handles this with triage rules. This change adds them, including the workspace triage's routing step, which Linear doesn't have.

## What Changes

- **Triage rules.** A rule is a condition plus actions. Each queue gets its own ordered list: one for the workspace triage, one for each team with triage on.
- **When they run.** Rules run when an issue enters a triage status:
  - created in triage;
  - routed into a team's triage (by hand, over MCP, or by a rule);
  - moved back into triage.

  A connector re-sync never runs them, and neither does an edit to an issue that is already in triage.
- **Conditions:** the issue's source (`mcp`, `generic`, a connector id, …), text in the title or description, its labels and its priority. Within a rule the conditions are all-of, and each condition is any-of over its values. A rule with no conditions matches every issue.
- **Actions:** route to a team, add labels, set priority, set the assignee, set the project, and accept (into the team's default status or a named status). The workspace's rules can route an unrouted issue. A route to a team with triage on then runs that team's rules ("chained"), and a loop guard stops cycles.
- **Order and conflicts.** Rules run top-down and every matching rule applies. For a single-valued property (priority, assignee, project, status), the first rule that sets it wins. A later rule that would change it is reported as a conflict in the rule's last run, not applied. Labels accumulate. A route ends the current queue's pass.
- **Recorded in the history** with the source `triage-rule`, so the timeline says "Triage rule" made the change. It is an own source: the inbox doesn't fill with rule edits.
- **Web:** a "Triage rules" section in Settings (the workspace's rules, while workspace triage is on) and in each team's settings (while triage is on). Rules can be added, edited, reordered by dragging, turned off and deleted.
- **MCP / agent chat:** `list_triage_rules`, `create_triage_rule`, `update_triage_rule` (which also turns a rule off) and `reorder_triage_rules`. There is no MCP delete, following the existing no-delete-tools rule.
- **Schema change:** a new `triage_rules` table. No existing table changes.

## Capabilities

### New Capabilities

- `triage-rules`: ordered rules per triage queue (workspace and team) that act on an issue when it enters triage, chained across a route, and managed on the web and over MCP.

### Modified Capabilities

None. Entry into triage, the triage actions and workspace routing keep their current requirements. Rules act after an issue has entered triage, through the same service operations.

## Impact

- **Server:**
  - `db/schema.ts` plus one migration (`triage_rules`);
  - new `services/triage-rules.ts`: CRUD, plus `runTriageRules`, which runs inside the caller's transaction;
  - a pure, unit-tested `services/triage-rules-match.ts` (matching and planning);
  - hooks in `createIssueTx` and `updateIssueTx` in `services/issues.ts`, where an issue lands in a triage status;
  - `services/sources.ts` (`triage-rule` joins `OWN_SOURCES`);
  - `tools.ts` and a tRPC `triageRule` router.
- **Web:**
  - a `TriageRules` component in `SettingsPage` and `TeamSettingsPage`, with condition/action editors built from the existing pickers;
  - `actorName` gains "Triage rule".
- **Connectors:** no code change. Issues they create in triage are subject to rules like any other.
- **Docs:** the CLAUDE.md Triage section.

## Non-goals

- Running rules on issues already waiting when a rule is created or changed (no "apply to existing" button yet).
- LLM-based suggestions: the separate `triage-suggestions` change.
- Rules outside triage (Linear-style workflow automations on status changes), and scheduled or time-based conditions.
- OR-groups or nesting of conditions beyond all-of conditions with any-of values.
- Triage responsibility or rotation. There is a single owner.
