# Tasks

## 1. Shared tool table

- [x] 1.1 Save the current MCP `tools/list` output (names, descriptions, input schemas) to a scratch file as a baseline
- [x] 1.2 Create `apps/server/src/tools.ts` with the `{ name, description, input, write, run(input, ctx) }` table and move every tool out of `mcp-tools.ts` into it, threading `ctx.source` where handlers passed `'mcp'`; verify `pnpm typecheck` passes
- [x] 1.3 Reduce `mcp-tools.ts` to registering the table with `source: 'mcp'`; verify `tools/list` matches the 1.1 baseline exactly and a `create_issue` over `pnpm mcp` still records `source = 'mcp'`

## 2. Attribution and configuration

- [x] 2.1 Add `agent-chat` to `OWN_SOURCES` (`services/inbox.ts`) and to `strictLabels` (`services/issues.ts`); verify with a db test that an `agent-chat` issue write creates no inbox row and an unknown group label is refused
- [x] 2.2 Add `AGENT_PROVIDER`, `AGENT_MODEL`, `ANTHROPIC_API_KEY` to `env.ts` and `.env.example`; add `@ai-sdk/anthropic` to the server; create `lib/agent-model.ts` (provider switch, `LLM_MODEL` fallback for openai-compatible) and verify a unit test covers configured / not-configured / anthropic-without-key

## 3. Storage

- [x] 3.1 Add `agent_chats` and `agent_messages` to `db/schema.ts` (FK cascade, `(chat_id, seq)` index) and run `pnpm db:generate`; verify the migration applies on API boot against a scratch database
- [x] 3.2 Create `services/agent-chats.ts` (create, list by `updated_at`, get with messages in `seq` order, append message, rename, delete, title from first message); verify with `agent-chats.db.test.ts` (list order, rename sets `title_custom`, delete cascades messages)

## 4. Agent loop and route

- [x] 4.1 Create `services/agent.ts`: system prompt (date, nickname, teams, rules), page context loaded server-side via `getIssue`/`getProject`/`getInitiative` + `presentDates`, tool table mapped to AI SDK tools with `source: 'agent-chat'`, result truncation, `stopWhen: stepCountIs(20)`, Anthropic cache control; verify a unit test of the prompt builder (context present/absent, trimming)
- [x] 4.2 Add `routes/agent.ts` (`POST /agent/chat`: 401 without a session, create chat if needed, store user message, stream with `abortSignal`, save the reply in `onFinish` incl. aborted) and mount it in `main.ts` before the static SPA; verify with curl: 401 unauthenticated, a streamed reply when signed in, both messages stored
- [x] 4.3 Add the tRPC `agent` router (`status`, `list`, `get`, `rename`, `delete`); verify `status` never returns the key and reports not-configured when no model is set

## 5. Web panel

- [x] 5.1 Add `@ai-sdk/react`, `react-markdown`, `remark-gfm` to the web app and `/agent` to the Vite proxy; verify `pnpm dev` serves `/agent/chat` through port 3100
- [x] 5.2 Create `lib/agentPanel.ts` (open / minimized / expanded / chat id store) and the route-derived page context hook; verify the chip resolves on issue, inbox preview, project tabs and initiative pages and is absent elsewhere
- [x] 5.3 Build `components/AgentPanel.tsx` (desktop floating section, not a Radix Dialog): header with history / new chat / minimize / expand / close, context chip with remove, message list with Markdown text and tool step rows (label + link, error state), composer with send/stop, not-configured state from `agent.status`, error-with-retry; invalidate queries when a write tool's output arrives; verify in the browser that bare-key list shortcuts still work with the panel open
- [x] 5.4 Chat history view in the panel (newest first, open, rename, delete via `ConfirmDialog`); verify reopening a chat restores its steps and a follow-up continues it
- [x] 5.5 Phone sheet (full height, visual-viewport sized, ≥16px input) and "Agent" in the `BottomTabBar` menu; verify at mobile viewport in the in-app browser
- [x] 5.6 Bind ⌘J (`SHORTCUTS.agent`, `inFields`, toggles; listed in the shortcuts sheet), add "Ask agent" to the palette and a sidebar entry; Esc closes only from inside the panel; verify ⌘J opens from a focused description editor
- [x] 5.7 Show `agent-chat` as "Agent" in `Actor` (robot pixel avatar in Humongous); verify on an issue the agent changed, in Default, Humongous and Console themes

## 6. Verification and docs

- [x] 6.1 End-to-end in the browser against a scratch database: on an issue page ask the agent to change status and priority, see the steps and the page update, check the activity shows "Agent" and the inbox has nothing new; ask it to delete the issue and confirm nothing is deleted; stop a run mid-way
- [x] 6.2 Run `pnpm typecheck` and `pnpm test`; both pass
- [x] 6.3 Add an "Agent chat" section to CLAUDE.md (tool table, route, storage, source, panel-is-not-a-dialog) and the `AGENT_*` settings to the Deploy notes

## 7. Claude plan provider

- [x] 7.1 Add `AGENT_PROVIDER=claude-code` (`ai-sdk-provider-claude-code`): tools bridged as an in-process MCP server, built-in tools off, settings isolated, API keys removed from its environment; verify `agent-model.test.ts` covers its config
- [x] 7.2 Strip the `mcp__taskapp__` prefix in the panel's step labels and refetch rule; verify `pnpm typecheck`
- [x] 7.3 Verify in the browser on the owner's plan: an update + comment on an issue shows as Agent steps and activity, and a shell request is refused

## 8. Bottom bar and chat tabs

- [x] 8.1 Panel store with open chats as tabs, per-chat working/unread status, tabs kept in localStorage; verify `pnpm typecheck`
- [x] 8.2 `AgentBar` at the bottom of the main panel (tabs, Agent button, history) and the panel above it with Linear's composer; every open chat stays mounted; verify in the browser that a chat keeps working in a background tab, then shows unread, and that tabs survive a reload and close
