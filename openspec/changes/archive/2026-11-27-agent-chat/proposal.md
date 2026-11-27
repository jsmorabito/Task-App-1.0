# Proposal

## Why

Linear's agent (⌘J) lets you ask questions about your work and change it in plain language without leaving the page
you're on. Task App can already be driven by Claude through MCP, but only from another app (Claude Code, claude.ai),
which has no idea what page you are looking at. The pieces for an in-app agent are already here — ~45 MCP tools over
the service layer, the AI SDK, `source` on every write — so this phase adds the loop and the panel.

## What Changes

- A bottom **agent bar** (desktop, like Linear's): a tab per open chat — several can be open and working at
  once — plus the Agent button and the history.
- A floating **agent chat panel**, opened with ⌘J (Linear's key) or a sidebar/palette entry: streaming replies,
  minimize / expand / close, a chip naming the current page (issue, project or initiative) whose record is given to
  the model as context, and tool calls shown as compact steps linking to what they changed. On phones it is a
  full-height sheet.
- **Chat history**: chats and their messages are stored, listed newest-first in the panel, can be reopened and
  continued, renamed and deleted. A chat's title is derived from its first message.
- **One tool table for MCP and the agent**: the tool definitions move out of `mcp-tools.ts` into a shared table that
  both the MCP server and the agent consume, so the agent can do exactly what MCP can, no more (no deletes).
  MCP behavior is unchanged.
- Writes by the agent carry `source: 'agent-chat'`: they appear in each issue's activity as the agent, but do not
  fill the Inbox (the owner asked for them), and they get the same strict label handling as `user`/`mcp`.
- **Model selection** via environment: `AGENT_PROVIDER` = `openai-compatible` (Ollama / LM Studio, reusing
  `LLM_BASE_URL`/`LLM_API_KEY`), `anthropic` (`ANTHROPIC_API_KEY`), or `claude-code` (the owner's Claude plan, no
  API key), plus `AGENT_MODEL`. With no model configured the
  panel says so instead of failing.

Front doors affected: **web UI** (new panel), **MCP** (refactor only, no behavior change). Connectors are unaffected.
**Schema changes**: two new tables, `agent_chats` and `agent_messages`.

## Non-goals

- Agent runs started by anything other than the chat: `@mentions` in comments, assigning an issue to an agent,
  scheduled or event-triggered runs (Linear's Loops). Later phases.
- Guidance (standing instructions) and skills (saved prompts / slash commands). Later phases.
- External MCP connectors, web access, code access, coding sessions.
- Deleting anything through the agent (MCP has no delete tools either).
- Multi-user anything; streaming to more than the one browser that asked.

## Capabilities

### New Capabilities

- `agent-chat`: the in-app agent chat — opening it, page context, what it may do and how its writes are attributed,
  chat history, model configuration and its absence.

### Modified Capabilities

None. The MCP tools move into a shared table, but `mcp-connector`'s requirements (auth, OAuth, Settings) don't change.

## Impact

- `apps/server`: new `services/agent.ts` (prompt + `streamText` loop), `services/agent-chats.ts` (history),
  `tools.ts` (shared tool table) with `mcp-tools.ts` reduced to registering it, new route `POST /agent/chat`
  (session-guarded, streaming) and a tRPC `agent` router (list/get/rename/delete chats), `env.ts` (`AGENT_*`,
  `ANTHROPIC_API_KEY`), `services/inbox.ts` (`OWN_SOURCES`), `services/issues.ts` (`strictLabels`), schema + migration.
- `apps/web`: `AgentPanel` (+ phone sheet), mounted in `Layout`; ⌘J in `SHORTCUTS`; palette command; Vite proxy for
  `/agent`; activity timeline shows the `agent-chat` source.
- Dependencies: `@ai-sdk/anthropic` (server), `@ai-sdk/react` (web).
- Hosted (Render): works with `AGENT_PROVIDER=anthropic`; Ollama isn't reachable there.
- Cost: with Anthropic, each message is a paid API call with ~45 tool schemas in the prompt.
