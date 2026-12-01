# Proposal: Triage suggestions

## Why

Triage rules handle the cases the owner can describe in advance. Most incoming issues aren't like that: "Ask landlord about the leak" should go to Tenant Association, and "Plugin crashes on startup" may repeat something already filed in Obsidian Plugins. A language model can read the issue and the workspace and make those suggestions, the way Linear's Triage Intelligence does. The owner still makes every decision with one click. The planned `triage-suggestions` change from the triage feature is this.

## What Changes

- **Suggestions for issues in triage:**
  - for an unrouted issue: the team it belongs to;
  - labels to add, from the labels the destination team can use;
  - likely duplicates among open issues;

  each with a short reason. They are computed by a language model when the issue is first shown in triage, cached, and recomputed only when the issue's title, description or team changes.
- **Shown on the triage banner** (issue page and the Triage page's preview) as chips:
  - "Route to Music";
  - "+ Idea" for each label;
  - "Duplicate of MUS-4?".

  One click applies each one through the existing actions (route, labels, mark as duplicate). A suggestion that has been applied, or no longer applies, disappears. Dismissing hides that issue's suggestions.
- **The model** is the one the agent chat uses, through the agent's provider settings: a local OpenAI-compatible model such as Ollama, or Anthropic on the hosted app. Suggestions are off when no model is configured, and `TRIAGE_SUGGESTIONS=off` turns them off explicitly.
- **Duplicate candidates** come from Postgres full-text search over open issues' titles and descriptions, so the model only judges a short list. This needs no embeddings yet.
- **MCP / agent chat:** `get_triage_suggestions(ref)`, read-only, so Claude can see the same suggestions.
- **Schema change:**
  - a new `triage_suggestions` table (one row per issue, cascade);
  - a GIN full-text index on `issues` (title and description).

## Capabilities

### New Capabilities

- `triage-suggestions`: model-made suggestions (team, labels, duplicates) for issues in triage. Computed on demand and cached, shown on the triage banner, applied with one click, and readable over MCP.

### Modified Capabilities

None. The triage banner gains a section, but the triage actions, routing and rules keep their current requirements; suggestions only call them.

## Impact

- **Server:**
  - `db/schema.ts` plus one migration (the table and the full-text index);
  - new `services/triage-suggestions.ts`: candidates, the prompt, the model call, caching, and validation of the model's output;
  - a pure, tested `triage-suggestions-core.ts` (the input hash, the candidate query text, and normalizing output against the real teams, labels and issues);
  - `lib/agent-model.ts` (a tool-less model for one structured call);
  - `env.ts` (`TRIAGE_SUGGESTIONS`);
  - `tools.ts` and the tRPC `triage` router.
- **Web:** `components/Triage.tsx` (`TriageBanner` gets a `TriageSuggestions` row: loading, chips, dismiss), plus the shared invalidation after applying.
- **Connectors:** none. Obsidian ignores suggestions.
- **Docs:** the Triage section of CLAUDE.md.

## Non-goals

- Applying suggestions automatically. That is what rules are for; a suggestion is never applied without a click.
- Suggesting priority, assignee, project or due date (team, labels and duplicates first, as Linear's Triage Intelligence leads with).
- Embeddings and semantic search (pgvector). Full-text candidates are enough to start; a later change can swap the candidate step.
- Background precomputation (a job queue or a LISTEN worker). Suggestions are computed when first viewed.
- Learning from accepted or dismissed suggestions.
