# Design: Triage suggestions

## Context

See proposal.md for the motivation. These parts of the current code shape the design:

- **Two LLM paths exist.**
  - `src/llm.ts`: the openai-compatible provider, used for quick-add (`generateText` + `Output.object`, `supportsStructuredOutputs: true`).
  - `lib/agent-model.ts`: the agent chat's provider choice (`openai-compatible` | `anthropic` | `claude-code`), with `agentConfig()` for "is it configured".

  Hosted (Render) has no Ollama, so a feature on `llm.ts` alone wouldn't work on the hosted app, which is where the owner tests.
- **Small local models ignore format hints** (CLAUDE.md gotchas). Output must be validated in code against real ids and names.
- **No background jobs.** The connector LISTEN connection is lazy and absent when hosted, and there is no scheduler.
- **`labels.description` exists** (it is the label settings page's description). Teams have no description.
- **No full-text search yet.** pgvector is in the image but unused.
- **The banner already has room for suggestions:** `TriageBanner` in `components/Triage.tsx`. The actions exist (`routeIssue`, `updateIssue({ labels })`, `addRelation({ kind: 'duplicateOf' })`).

## Goals / Non-Goals

**Goals:**

- Works wherever the agent chat works: a local model on the Mac, and Anthropic when hosted. One configuration, not a second set of env vars.
- The page never waits on the model. Failures are quiet and retryable.
- One model call per issue version, even with two tabs open.
- A model's invented names can never reach the database.

**Non-Goals:**

- Precomputing in the background, streaming partial suggestions, and embeddings. See the proposal's non-goals.

## Decisions

### 1. The model: the agent's provider, called without tools

Add `suggestionModel(e)` to `lib/agent-model.ts`. It returns a tool-less `LanguageModel` for the configured provider, or `null` when `agentConfig()` says the agent isn't configured, or when `TRIAGE_SUGGESTIONS=off`.

- **`openai-compatible`**: `supportsStructuredOutputs: true`, as in `llm.ts`.
- **`anthropic`**: `createAnthropic`.
- **`claude-code`**: the Claude Code provider with `tools: []`, `allowedTools: []` and the same lockdown as the agent chat. Its structured-output support has to be checked first (task 1.2). If it can't return an object reliably, suggestions fall back to "unavailable" for that provider, rather than parsing prose.

The call is `generateText({ output: Output.object({ schema }), temperature: 0, abortSignal: 120s })` (not the deprecated `generateObject`). The timeout is 120 seconds because of the check below.

_Alternative considered:_ `llm.ts` only. Rejected: it wouldn't work hosted, and it would need a second model setting.

### 2. Computed on first view, cached by an input hash

`triage_suggestions` has these columns:

- `issue_id` (PK, FK cascade);
- `input_hash`;
- `status` (`ready` | `failed`);
- `team_id` (nullable, FK set null);
- `labels` (jsonb `{ name, reason }[]`);
- `duplicates` (jsonb `{ issueId, reason }[]`);
- `team_reason`;
- `error` (text);
- `model`;
- `dismissed_hash` (nullable);
- `created_at`.

`input_hash` is a SHA-256 of the issue's title, description and team id (pure, tested). It does not cover the label set: applying a label must not recompute; it only filters.

The flow is `getSuggestions(ref)`, through tRPC `triage.suggestions` and MCP:

1. **Not in triage, or unavailable:** return `{ available: false, reason }`.
2. **A cached row matches the hash:** return it, filtered as in §5. A `failed` row is returned as failed, and the web offers a retry, which passes `refresh: true`.
3. **Otherwise compute.** The model call runs **outside any transaction**, then the row is upserted.

**Deduplication.** An in-process `Map<issueId:hash, Promise>` shares one call between concurrent requests in the API process. The MCP process (stdio) has its own map, which is acceptable: at worst one extra call.

The web query uses `staleTime: Infinity` per issue id and hash, and invalidates after a triage mutation. It never blocks the banner: the triage actions render immediately, and the suggestions row shows a small `Loading`.

_Alternative considered:_ compute in `createIssueTx` or in a LISTEN worker. Rejected: a model call inside the write transaction would hold locks for seconds, and there is no worker when hosted.

### 3. What the model sees, and what it may answer

The prompt is built by a pure function (`buildSuggestionPrompt`, unit-tested on shape and limits). It contains:

- **the issue:** title and description, truncated to 4,000 characters;
- **the teams,** for an unrouted issue only: each regular team's key, name and parent, plus up to 5 recent issue titles per team as examples of what goes there. The titles help the model, because teams have no descriptions.
- **the labels:** the names and descriptions the team can use (`listLabelsFor`), excluding groups. For an unrouted issue, the labels of the candidate teams, with their team key.
- **the duplicate candidates:** up to 15 open, non-trashed issues found by full-text search (§4), as `identifier: title`.

The output schema is:

```ts
{ team: { key: string, reason: string } | null,
  labels: { name: string, reason: string }[],      // ≤3
  duplicates: { identifier: string, reason: string }[] }  // ≤3
```

**Normalization** is pure and tested, and drops anything that isn't real:

- a team key matching no regular team;
- a label name not offered (case-insensitive), or one already on the issue;
- an identifier not among the candidates.

Reasons are trimmed to 200 characters. The system prompt says to suggest nothing rather than guess.

### 4. Duplicate candidates: Postgres full-text search

The migration adds an expression GIN index:

```sql
create index issues_fts_idx on issues
  using gin (to_tsvector('simple', title || ' ' || coalesce(description, '')))
```

The `simple` config is used on purpose: no stemming dictionary to pick, and it handles mixed-language titles. The query is built from the new issue's title words (and the first 50 words of its description):

- words are lowercased;
- stopwords are dropped (a short list in the pure module);
- the terms are OR-ed with `to_tsquery('simple', …)`;
- results are ranked with `ts_rank`;
- the query covers open (not completed or canceled) issues that are not trashed and are not the issue itself, across all teams, with a limit of 15.

An issue with no usable words gets no duplicate candidates, so no duplicate suggestions.

_Alternative considered:_ pgvector embeddings. Rejected for now: they need an embedding model in both environments and a backfill. This step can be swapped later, because the model only sees the candidate list.

### 5. Showing and applying

`getSuggestions` filters at read time:

- drop labels the issue now has;
- drop a team suggestion once the issue is routed;
- drop duplicates that are now closed or trashed;
- return nothing while `dismissed_hash === input_hash`.

`dismissSuggestions(ref)` sets `dismissed_hash`.

The web, `TriageSuggestions` inside `TriageBanner`, applies each chip through the existing mutations:

| Chip | What it calls |
|---|---|
| Team chip | `triage.route({ teamKey })`. This lands in that team's triage, which runs its rules, as for a manual route. |
| Label chip | `issue.update({ labels: [...current, name] })`. On an unrouted issue it adds `teamKey` (the suggested team): a team move into that team's triage with the label, so it is never created in the hidden intake team (found while building). No team suggestion means no label suggestions. |
| Duplicate chip | `issue.addRelation({ kind: 'duplicateOf' })`, with the usual toast |

Every apply is the owner's (`source: 'user'`). The banner's existing `useTriageRefresh` covers invalidation, plus `triage.suggestions` for the issue. The chips follow the theme rules: they show text, not just color, and work in the Console theme. A reason shows in a `Tooltip`.

### 6. Where it is shown

The banner shows on the issue page and on the Triage page's preview, both through `IssueDetailPage`. On phones, `IssuePhoneView` shows the same chips under the banner. The Triage list rows don't show suggestions, so opening the list doesn't trigger N model calls.

## Risks / Trade-offs

- **[Risk] Sending issue text to Anthropic when hosted.** → This is the same provider and the same data path the owner already chose for the agent chat. `TRIAGE_SUGGESTIONS=off` disables it independently. The spec limits the payload: no comments, and no other issues' descriptions.
- **[Risk] Slow local models** (over a minute on the owner's Mac). → The call is non-blocking, with a 120-second timeout, a `failed` row and a retry. The hash cache means each issue is paid for once.
- **[Checked] Structured output per provider** (task 1.2, 2026-12-01, a small team + labels schema on "Ask landlord about the leak in the bathroom"):
  - **Claude Code (haiku):** a valid object in about 9 seconds. It picked TEN.
  - **The local Ollama model** (`Qwopus3.5-9B`, through openai-compatible): a valid object, also TEN, but in about 78 seconds, including loading the model.

  So both providers work. The timeout is 120 seconds, not 30, or the local model would always fail. The banner's loading state matters more locally.
- **[Trade-off] Full-text search misses paraphrased duplicates** ("app won't open" vs "crash on launch"). This is accepted for a first version, and the candidate step is isolated for an embeddings upgrade.
- **[Risk] Stale suggestions after a rule changes the issue on entry.** → Rules run inside the create transaction, before the issue is ever shown, so suggestions are computed afterwards. Labels added later are filtered out at read time.

## Migration Plan

- One Drizzle migration: the `triage_suggestions` table and the GIN index. On large tables the GIN build takes a moment, which is fine at this scale. No backfill; rows appear as issues are viewed.
- **Rollback:** set `TRIAGE_SUGGESTIONS=off`, or revert. The table and index are harmless.

## Open Questions

- None blocking. Possible follow-ups:
  - suggest priority and assignee;
  - precompute when an issue enters triage once a job runner exists;
  - embeddings for duplicate candidates.
