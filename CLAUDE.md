# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

A personal, local-first, open-source Linear alternative. Single user for now. Goals that shape decisions:
Linear-style data model and speed, lots of integrations with the owner's other apps (Mail, Trainer, News),
local LLMs (Ollama / LM Studio), and Obsidian. The server is meant to run on the owner's Mac (so it can reach
Ollama and the vault), optionally reached from a phone over Tailscale.

## Monorepo Structure

pnpm v10 workspaces + Turbo. Node 22.

- `apps/server/` — Hono API + tRPC + Drizzle/Postgres + MCP server (stdio)
- `apps/web/` — React 19 + Vite + React Router (library mode) + Tailwind v4 SPA
- `packages/connectors/` — the `Connector` interface, the registry, and each integration

Ports: web `3100`, API `4100`, Postgres `5434` (chosen to avoid Mail's 3000/8787/5433 and Trainer's 3000/4000).

## Commands

```bash
pnpm go              # db:up + all dev servers
pnpm dev             # web + API via Turbo
pnpm db:up           # Postgres (pgvector) in Docker; db:stop / db:down / db:clean (wipes data)
pnpm db:generate     # after editing apps/server/src/db/schema.ts -> writes a migration
pnpm db:push         # apply schema directly (dev shortcut); db:studio opens Drizzle Studio
pnpm typecheck       # all packages
pnpm mcp             # run the MCP server on stdio (for MCP clients, not for humans)
```

Migrations are applied automatically when the API starts (`runMigrations()` in `apps/server/src/main.ts`).
A fresh database is seeded with one team, `TSK` ("Tasks"), so issues can be created immediately.

## Architecture

### One service layer, three front doors

All business logic lives in `apps/server/src/services/` (`issues.ts`, `teams.ts`). Everything calls it:
tRPC routers (the web UI), the MCP server (`src/mcp.ts`), and connectors (via `connector-context.ts`).
**Add behavior to a service, not to a router or tool handler.** Input schemas are shared in
`services/schemas.ts` so tRPC and MCP accept identical shapes.

### End-to-end types, no codegen

`apps/web` does `import type { AppRouter } from '@task-app/server/trpc'`. Keep that import type-only
(it must never pull server runtime code into the browser bundle).

### Data model (`src/db/schema.ts`)

Mirrors Linear: team → workflow states (typed: backlog/unstarted/started/completed/canceled) → issues, plus
projects, cycles, labels, relations, comments. Issue identifiers (`TSK-12`) are `team.key` + a per-team counter
incremented inside the create transaction. `priority` follows Linear: 0 none, 1 urgent, 2 high, 3 medium, 4 low.
`issues.description` is Markdown (it is what will sync with Obsidian).
Anywhere an issue is referenced (`ref`) it may be a uuid **or** an identifier — `resolveIssueId()` handles both.

### Connectors (`packages/connectors`)

A connector implements `pull()` and/or `webhook()` and receives a `ConnectorContext` — it never touches the
database. `ctx.upsertIssue()` dedupes on `(connector id, externalId)` via the `external_links` table, and on a
re-sync only refreshes title/description/url; it never overwrites status/priority the user changed.
Register new connectors in `packages/connectors/src/index.ts`. Endpoints: `POST /webhooks/:id`,
`POST /connectors/:id/pull`, `GET /connectors`. Set `API_TOKEN` to require a bearer token on them.
`generic` is a catch-all webhook: anything that can POST JSON can create tasks.

### Local LLM (`src/llm.ts`)

Vercel AI SDK against any OpenAI-compatible endpoint (`LLM_BASE_URL`, `LLM_MODEL` in `.env`).

## Gotchas (learned the hard way)

- **`ai` is v7**: `generateObject` is deprecated — use `generateText({ output: Output.object({ schema }) })` and
  read `result.output`.
- **`supportsStructuredOutputs: true` is required** on the openai-compatible provider, otherwise the JSON
  schema is never sent to the model (only a warning is logged) and small models return prose.
- **Small local models ignore format hints** (e.g. return ISO timestamps for a `YYYY-MM-DD` field, or add
  priority words as labels). Normalize/validate model output in code; don't trust the prompt.
- **MCP over stdio: never write to stdout** (`console.log`). Use `console.error`. Run it with
  `pnpm --silent` so pnpm's banner doesn't corrupt the protocol stream.
- **Drizzle relational queries reject `readonly` `orderBy` arrays** in a shared `as const` `with` config;
  sort in code (see `getIssue`).
- **zsh globs `workspace:*`**: quote it when adding workspace deps: `pnpm add '@task-app/x@workspace:*'`.
- **Starting the API twice** fails with EADDRINUSE while the old process keeps serving stale code — check
  `lsof -iTCP:4100 -sTCP:LISTEN` before assuming a restart took effect.
- No auth yet. tRPC is open, and connectors are open unless `API_TOKEN` is set. Add Better Auth (already used in
  the Mail app) before exposing beyond localhost/Tailscale.

## Code Style

- 2-space indent, single quotes, semicolons, 100-char lines (Prettier). TypeScript strict; avoid `any`.
- `verbatimModuleSyntax` is on: use `import type` / `type` specifiers for type-only imports.
- Tailwind v4, CSS-first: theme tokens live in `apps/web/src/index.css` under `@theme`. No `tailwind.config.js`.
- Conventional commits (`feat:`, `fix:`, `refactor:`).

## Not built yet (planned)

Optimistic updates / true local-first sync · auth · cycles & relations UI · command palette (`cmdk`) ·
job scheduler for connector `pull()` (`pg-boss`, no Redis) · Obsidian connector (issues ↔ `.md` files with YAML
frontmatter, via a file watcher) · embeddings/semantic search (`pgvector` is already in the DB image) ·
Mail / News / Trainer connectors · Tauri wrapper + global quick-add hotkey.
