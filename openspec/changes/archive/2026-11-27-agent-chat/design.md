# Design

## Context

- `apps/server/src/mcp-tools.ts` registers ~45 tools inline with `server.registerTool(name, { description,
inputSchema: <zod shape> }, handler)`. Handlers are thin calls into `services/*`, wrapping results with `json()`.
  Where a service records history, the handler passes `source: 'mcp'` (11 call sites); others (projects) take none.
- `llm.ts` already uses AI SDK v7 (`ai`) with `@ai-sdk/openai-compatible` for quick-add parsing; `env.ts` has
  `LLM_BASE_URL` / `LLM_MODEL` / `LLM_API_KEY`.
- Auth: `isAuthenticated(c)` checks the session cookie (true when sign-in is off). tRPC is session-guarded; machine
  routes use the bearer token. `main.ts` mounts route groups before the static SPA.
- The browser has no push channel: MCP writes only show up when a query refetches.
- `services/inbox.ts` has `OWN_SOURCES = ['user', 'obsidian', 'recurring']`; `services/issues.ts` has
  `strictLabels = source === 'user' || source === 'mcp'`. The web `Actor` maps `source` to a display name.
- Shortcut suspension treats any `[role="dialog"][data-state="open"]` as an open overlay (see CLAUDE.md, Keyboard
  navigation). The web app has no Markdown renderer — comments are shown as plain text.

## Goals / Non-Goals

**Goals:**

- The agent and MCP share one tool definition each, so they can't drift.
- The server owns chat history; the browser sends only the new message.
- A chat panel that does not freeze the rest of the app's keyboard shortcuts while open.

**Non-Goals:**

- Background runs that outlive the request (the run ends if the browser disconnects).
- Exposing a subset of tools per model, or tool-level approval prompts.
- Push updates to other open tabs.

## Decisions

### 1. A shared tool table (`apps/server/src/tools.ts`)

Each tool becomes `{ name, description, input: ZodRawShape, write: boolean, run(input, ctx) }` where
`ctx = { source: string }`. `mcp-tools.ts` shrinks to a loop: `registerTool(t.name, { description, inputSchema:
t.input }, (args) => json(await t.run(args, { source: 'mcp' })))`. The agent maps the same table to AI SDK
`tool({ description, inputSchema: z.object(t.input), execute: (args) => t.run(args, { source: 'agent-chat' }) })`,
returning the raw object (the SDK serializes it). `write` marks tools that change data, for the web to know when to
refetch and for labels.

_Alternative:_ connect the agent to the MCP server through the AI SDK's MCP client over an in-memory transport. No
refactor, but every result round-trips through MCP text content, and the source would be fixed at `mcp` — the agent's
writes would be indistinguishable from Claude-over-MCP. Rejected.

### 2. Streaming over a Hono route using the AI SDK UI message protocol

`POST /agent/chat` (`routes/agent.ts`, mounted in `main.ts`; 401 unless `isAuthenticated(c)`; not opened by
`API_TOKEN`). Body: `{ chatId?, message: UIMessage, context?: { kind: 'issue'|'project'|'initiative', id } }`. The
route creates the chat if needed, stores the user message, loads the chat's messages, runs `streamText`, and returns
`result.toUIMessageStreamResponse({ originalMessages, onFinish })`, saving the assistant message in `onFinish` (also
when aborted, with what was produced). `streamText` gets `abortSignal: c.req.raw.signal`, so Stop (or closing the tab)
ends the run before any further tool call. The chat id is returned in a response header / message metadata so a new
chat's id reaches the client.

Web: `@ai-sdk/react` `useChat` with `DefaultChatTransport({ api: '/agent/chat', credentials: 'include',
prepareSendMessagesRequest })` sending only the last message. Vite proxies `/agent`.

_Alternative:_ a tRPC subscription. The app has no SSE/WS link and we'd re-implement the tool-part protocol that
`useChat` renders for free. Rejected. Chat list/get/rename/delete and `status` are ordinary tRPC procedures
(`agent` router), since they don't stream.

### 3. Storage

- `agent_chats`: `id uuid`, `title text` (first message, ≤80 chars), `title_custom boolean`, `created_at`,
  `updated_at` (bumped per message; list order).
- `agent_messages`: `id text` (the UIMessage id), `chat_id` FK `ON DELETE CASCADE`, `role`, `parts jsonb`,
  `metadata jsonb` (page context of a user message, model id and token usage of a reply), `created_at`, plus a
  `seq serial` for stable ordering. Index on `(chat_id, seq)`.

Stored as UIMessages so reopening a chat feeds `useChat` directly and `convertToModelMessages` rebuilds the model
history. The history is not a source of truth for anything else; deleting a chat touches only these rows.

### 4. Page context is fetched fresh, not trusted from the client

The client sends `{ kind, id }` only. The server loads the record with `getIssue` / `getProject` / `getInitiative`
(through `presentDates`, so fuzzy dates are tokens), trims long text, and puts it in the system prompt for that turn
("The owner is looking at …"). It is recorded in the user message's `metadata` so history can show the chip, but the
record itself is not stored — a later turn re-reads the current state.

Web derives the context from the route (`/issue/:ref`, `/inbox/:ref`, `/project/:id/*`, `/initiative/:id`); removing
the chip suppresses it until the route changes.

### 5. Prompt and loop

System prompt (`services/agent.ts`): today's local date, the owner's nickname, the team list with keys, the page
context, and fixed rules — refer to issues by identifier, don't invent ids, read before writing, ask before changing
more than ~10 issues at once, say plainly when something isn't possible (no delete). `stopWhen: stepCountIs(20)`.
Tool results larger than ~20k characters are truncated with a note, so a big `list_issues` can't blow the context.
With Anthropic, the system prompt and tools are marked for prompt caching (`providerOptions.anthropic.cacheControl`).

### 6. Model selection (`lib/agent-model.ts`)

`AGENT_PROVIDER` = `openai-compatible` (default; reuses `LLM_BASE_URL`/`LLM_API_KEY`) or `anthropic`
(`@ai-sdk/anthropic`, `ANTHROPIC_API_KEY`). `AGENT_MODEL` falls back to `LLM_MODEL` for `openai-compatible` only.
`agent.status` (tRPC) reports `{ configured, provider, model }` — never the key — so the panel can show the
not-configured state. `.env.example` documents both, suggesting a tool-capable model.

### 7. Attribution

New source `agent-chat`: added to `OWN_SOURCES` (not in the inbox) and to `strictLabels`. Web `Actor` shows it as
"Agent" with the same robot pixel avatar as MCP. Where tools call services without a source today (projects), nothing
changes.

### 8. The panel is not a dialog

`AgentPanel` is a `section` (`aria-label="Agent"`) fixed bottom-right on desktop, not a Radix `Dialog`: an open
dialog suspends every bare-key shortcut app-wide, which would make the page unusable while the chat sits open (as in
Linear). Bare keys typed in its textarea are already suspended by the text-field rule. Esc closes it only when focus
is inside it. ⌘J is a `SHORTCUTS` entry (`mod+j`, `inFields`, `overDialogs: false`) bound in `Layout`; the palette
gets "Ask agent". Panel state (open, minimized, expanded, current chat id) lives in a small module store
(`lib/agentPanel.ts`, `useSyncExternalStore`) so the palette and sidebar can open it. On phones it renders as a
full-height sheet sized to the visual viewport, like `CreateIssueSheet`, and the `BottomTabBar` Menu gets "Agent".

### 9. Rendering replies

Assistant text renders with `react-markdown` + `remark-gfm` (no raw HTML), styled with tokens. Tool parts render as
step rows: a per-tool label ("Updated TSK-12", "Listed 14 issues") built from the tool name and its output's
`identifier` / `id`, linking to the record; unknown tools fall back to the tool name; errors show the message with
`text-destructive` plus an icon. When a `write` tool's output arrives, the panel calls
`queryClient.invalidateQueries()` so the page behind reflects the change.

## Risks / Trade-offs

- [Small local models call tools badly] → documented; `anthropic` is the recommended provider; errors from bad tool
  input come back as tool errors the model can correct, not crashes.
- [Prompt injection from issue text written by webhooks, email or connectors] → the agent has no delete tools, every
  write is shown as a step and recorded in activity; the only outbound request a tool makes is `add_link`'s preview
  fetch, already SSRF-guarded. Accepted for a single owner; revisit before Loops (runs nobody watches).
- [Cost: ~45 tool schemas per request] → prompt caching on Anthropic; step cap; usage recorded in message metadata.
- [Request held open for a long run; Render's free plan may cut long connections] → step cap keeps runs short; an
  aborted run still saves its partial reply.
- [Refactoring `mcp-tools.ts` could change MCP behavior] → mechanical move; verify `tools/list` output is identical
  before and after (names, descriptions, schemas).

## Migration Plan

Additive: two new tables via `pnpm db:generate`, applied on boot. No data migration. Hosted, set `AGENT_PROVIDER=
anthropic`, `AGENT_MODEL`, `ANTHROPIC_API_KEY` on Render. Rollback: revert the code; the tables can stay or be dropped.

## Implementation notes

Where the build differs from the decisions above:

- **Chat ids come from the web** (`crypto.randomUUID()`, useChat's id); the route creates the chat on its first
  message. No response header is needed.
- **The reply is stored from a tee of the UI message stream** (`readUIMessageStream`), not `onEnd`: the SDK skips
  `onEnd` when the browser cancels the response, which lost stopped replies in testing.
- **The panel stays mounted once opened** (hidden when closed or minimized), so a reply keeps streaming.
- **Reasoning parts** (thinking models) render as a collapsed "Thought" block, and a finished reply with no text says
  "The agent ended without a reply" — small local models do that.
- **Ollama's default 4096-token context is too small** for the tool definitions; documented in `.env.example`.
- **`claude-code` provider** (added after review, so the owner can use their Claude plan): `ai-sdk-provider-claude-code`
  wraps the Claude Agent SDK as an AI SDK model. Claude Code executes tools itself, so the tool table is bridged as an
  in-process MCP server (`createAiSdkMcpServer`) and every built-in tool is disabled; see CLAUDE.md for the lockdown.
- **Bottom bar and open-chat tabs** (added at the owner's request, after Linear's layout): `components/AgentBar.tsx`
  at the bottom of the main panel; the panel floats just above it. Every open chat's conversation stays mounted
  (hidden unless shown), which is what lets a background chat keep streaming; `setBusy` from each conversation drives
  the tab's working / unread marks. Tabs persist in `localStorage` (`agent-open-chats`) and prune themselves against
  `agent.list`.
