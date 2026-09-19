# Tasks

A personal, open-source, local-first take on Linear — built to plug into your other apps, local LLMs, and Obsidian.

**Stack:** React + Vite + Tailwind · Hono + tRPC · Drizzle + Postgres · MCP · Vercel AI SDK (OpenAI-compatible, so Ollama / LM Studio work)

## Run it

```bash
pnpm install
cp .env.example .env     # optional; set LLM_MODEL to enable "Fill with AI"
pnpm go                  # starts Postgres (Docker), the API, and the web app
```

Open <http://localhost:3100>. Press **C** to create an issue.

## Integrations

**Any app → tasks** (webhook). Re-posting the same `source` + `externalId` updates the issue instead of duplicating it:

```bash
curl -X POST localhost:4100/webhooks/generic \
  -H 'content-type: application/json' \
  -d '{"title":"Reply to Sam","source":"mail","externalId":"<thread-id>","url":"https://…","priority":2,"labels":["mail"]}'
```

Fields: `title` (required), `source`, `externalId`, `url`, `description`, `priority` (0 none · 1 urgent · 2 high · 3 medium · 4 low), `dueDate` (`YYYY-MM-DD`), `labels[]`, `teamKey`.
Set `API_TOKEN` in `.env` and send `Authorization: Bearer <token>` to protect it.

**Claude / any MCP client → tasks.** Tools: `list_teams`, `list_issues`, `get_issue`, `create_issue`, `update_issue`, `add_comment`.

```bash
claude mcp add task-app -- pnpm --silent -C "$(pwd)" mcp
```

**Local LLM.** Set `LLM_BASE_URL` / `LLM_MODEL` in `.env` (defaults target Ollama on `:11434`). The create dialog's
**Fill with AI** turns a loose sentence into title, priority, due date, and labels.

**New connectors** live in `packages/connectors/src/connectors/` — implement `webhook()` and/or `pull()`, register it in
`packages/connectors/src/index.ts`. See `CLAUDE.md` for the architecture.
