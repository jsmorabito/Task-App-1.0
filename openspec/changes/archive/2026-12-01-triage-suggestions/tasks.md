# Tasks

## 1. Model access

- [x] 1.1 Add `TRIAGE_SUGGESTIONS` (`on` | `off`, default `on`) to `env.ts`. Add `suggestionModel(e)` to `lib/agent-model.ts`: it returns a tool-less model for the agent's provider, or `null` with a reason when the agent isn't configured or suggestions are off. Verify with unit tests for the config resolution, the way `agentConfig` is tested: each provider, missing settings, and off.
- [x] 1.2 Check structured output per provider with a throwaway script: `generateText` + `Output.object` for a small schema, against the local Ollama model and against the Claude Code provider. If Claude Code can't return an object reliably, make `suggestionModel` report it as unavailable with that reason. Verify that the script's results are recorded in the change's design.md under Risks.

## 2. Schema

- [x] 2.1 Add the `triage_suggestions` table to `apps/server/src/db/schema.ts`:
  - `issue_id` (PK, FK cascade);
  - `input_hash`, `status`;
  - `team_id` (FK set null);
  - `team_reason`;
  - `labels` and `duplicates` (jsonb);
  - `error`, `model`;
  - `dismissed_hash`;
  - `created_at`.

  Run `pnpm db:generate`, then add the full-text GIN index on `issues` (`to_tsvector('simple', title || ' ' || coalesce(description, ''))`) to the migration by hand. Verify that the migration applies on a scratch DB, and that `explain` on the candidate query uses the index.

## 3. Pure core

- [x] 3.1 Write `services/triage-suggestions-core.ts`, covering:
  - `inputHash(issue)`;
  - `searchTerms(title, description)` (lowercase, stopwords out, OR-query text, empty when nothing is left);
  - `buildSuggestionPrompt({ issue, teams, labels, candidates })` with truncation limits;
  - `normalizeSuggestions(output, offered)`, which drops unknown teams, labels and identifiers and labels the issue already has, caps at 3 each, and trims reasons to 200.

  Verify with `triage-suggestions-core.test.ts`, which covers each drop rule, the caps, the hash changing with title, description or team but not labels, and the empty search terms.

## 4. Service

- [x] 4.1 Write `services/triage-suggestions.ts`:
  - `duplicateCandidates(issue)`: full-text search, open and non-trashed, not the issue itself, limit 15;
  - `getSuggestions(ref, { refresh })`: available check, hash cache, compute outside any transaction with a 120s abort, upsert `ready`/`failed`, an in-process in-flight map, and read-time filtering (applied labels, routed issue, closed duplicates, dismissed);
  - `dismissSuggestions(ref)`.

  Verify in `triage-suggestions.db.test.ts` with a `MockLanguageModelV4` (like `agent.db.test.ts`), covering:
  - an unrouted issue gets a team and labels;
  - an invented label or team is dropped;
  - a second call doesn't call the model;
  - an edit recomputes;
  - concurrent calls make one model call;
  - a model error gives `failed`, and `refresh` retries;
  - not in triage, or off, gives unavailable with no model call;
  - dismiss hides the suggestions until the next edit.
- [x] 4.2 Add the tRPC `triage.suggestions({ ref, refresh? })` and `triage.dismissSuggestions({ ref })` procedures, and the MCP tool `get_triage_suggestions` (read-only) in `TOOLS`. Verify with `pnpm typecheck`, and by calling the tool against a scratch DB with the mock model.

## 5. Web

- [x] 5.1 Build `TriageSuggestions` in `components/Triage.tsx`, rendered by `TriageBanner` on desktop and phone:
  - a query with `staleTime: Infinity`;
  - a `Loading` sprite while computing;
  - chips for the team (route), "+ label" and "Duplicate of X?", each with a `Tooltip` reason;
  - dismiss, and a retry on failure;
  - nothing at all when unavailable.

  Apply each chip through the existing mutations, and invalidate `triage.suggestions` with `useTriageRefresh`. Use tokens only, and text plus shape so it reads in Console. Verify in the browser against a scratch API and DB with a local model: each chip applies and disappears, and the triage actions work while suggestions load.
- [x] 5.2 Keep the Triage list rows free of suggestions (only the preview or issue page asks for them). Verify in the browser's network log that opening `/triage` with several issues makes no `triage.suggestions` request until one is previewed.

## 6. Docs and verification

- [x] 6.1 Add a paragraph on triage suggestions to the Triage section of CLAUDE.md: the model reuse, the hash cache, no background job, normalization against real names, full-text candidates, `TRIAGE_SUGGESTIONS`, and the MCP tool. Remove `triage-suggestions` from "Not built yet". Verify by reading it back against the code.
- [x] 6.2 Run `pnpm typecheck` and `pnpm test` (with `TEST_DATABASE_URL` pointed at a scratch DB). Verify that all pass.
- [x] 6.3 End to end with the owner's local model:
  1. Turn on workspace triage.
  2. Create "Ask landlord about the leak" and "Plugin crashes on startup" over MCP, next to an existing similar plugin issue.
  3. Open each issue.

  Verify that sensible team, label and duplicate chips appear, apply them, and check the timelines show the owner's changes.
