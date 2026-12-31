<img src="docs/logo.svg" alt="Tasker logo" width="96" height="96" />

# Tasker

An open-source, local-first issue tracker for you or a small team — built to plug into your other apps, local LLMs, and Obsidian.

**Stack:** React + Vite + Tailwind · Hono + tRPC · Drizzle + Postgres · MCP · Vercel AI SDK (OpenAI-compatible, so Ollama / LM Studio work)

## Run it

```bash
pnpm install
cp .env.example .env     # optional; set LLM_MODEL to enable "Fill with AI"
pnpm go                  # starts Postgres (Docker), the API, and the web app
```

Open <http://localhost:3100>. Press **C** to create an issue. Light, dark, or system theme is under **Settings**.

## Integrations

**Any app → tasks** (webhook). Re-posting the same `source` + `externalId` updates the issue instead of duplicating it:

```bash
curl -X POST localhost:4100/webhooks/generic \
  -H 'content-type: application/json' \
  -d '{"title":"Reply to Sam","source":"mail","externalId":"<thread-id>","url":"https://…","priority":2,"labels":["mail"]}'
```

Fields: `title` (required), `source`, `externalId`, `url`, `description`, `priority` (0 none · 1 urgent · 2 high · 3 medium · 4 low), `dueDate` (`YYYY-MM-DD`), `labels[]`, `teamKey`.
Set `API_TOKEN` in `.env` and send `Authorization: Bearer <token>` to protect it.
Issues go to the first workspace; add `?workspace=<address>` (the part after `/w/`) for another one you're in.

**Claude / any MCP client → tasks.** Tools: `list_teams`, `list_issues`, `get_issue`, `create_issue`, `update_issue`, `add_comment`.

```bash
claude mcp add task-app -- pnpm --silent -C "$(pwd)" mcp
```

**Local LLM.** Set `LLM_BASE_URL` / `LLM_MODEL` in `.env` (defaults target Ollama on `:11434`). The create dialog's
**Fill with AI** turns a loose sentence into title, priority, due date, and labels.

**Obsidian (two-way).** Point the app at a vault and your issues become notes, and note edits flow back:

```bash
# .env — the folder that contains .obsidian; notes go in <vault>/Tasks
OBSIDIAN_VAULT_PATH=/Users/you/Documents/My Vault
# optional: which workspace to sync with (the part after /w/ in its address); the first one if unset
OBSIDIAN_WORKSPACE=main
```

Restart the API, then check **Settings → Integrations**. Each issue is a note like `TSK-12 Read the paper.md`:

```markdown
---
id: TSK-12
aliases: [TSK-12]
status: In Progress
priority: high # none · urgent · high · medium · low
due: 2026-10-01
labels: [reading]
---

Description goes here, as Markdown.
```

Edit any property or the body in Obsidian and the issue updates; change the issue (in the app, or through Claude
via MCP) and the note updates. Create a note in the folder with no `id` and it becomes a new issue. `[[TSK-12]]`
links resolve through the alias. Your own properties and comments in the frontmatter are left alone.
Safety: deleting a note never deletes the issue, deleting an issue moves its note to the vault's `.trash`, and a note
with invalid frontmatter is never touched.

## Self-host for a team

On your own server, with Docker: `cd selfhost && ./taskapp setup` starts the app, its database and HTTPS, and `./taskapp backup`,
`restore` and `update` look after it. See [docs/self-hosting.md](docs/self-hosting.md), and the
[changelog](CHANGELOG.md) for what each release brings.

## Deploy (Render + Supabase)

The app ships as one Docker image (the API also serves the web app). `render.yaml` runs it on
[Render](https://render.com), and the database is a **Supabase** project (compute on
Render, Postgres on Supabase), because Render's own free Postgres is deleted after 30 days with no backups.

**What the free plan means.** `render.yaml` uses Render's free web service. It sleeps after 15 idle minutes and takes
about a minute to wake, so the first page load — or a webhook from another app — after a quiet spell is slow and can
time out. Free instance hours are shared across your whole Render workspace (750/month), so don't keep two free services
awake with a pinger. For always-on, change `plan: free` to a paid plan in `render.yaml` ([pricing](https://render.com/pricing)).

1. **Commit and push** this repo to GitHub.
2. **Create a new Supabase project** for it. Use a _new_ one, not another app's: this app needs its own empty database (the
   data-copy script refuses a database that holds another app's tables). Pick a region near Render's — `us-east-1`
   matches `region: virginia` in `render.yaml` (`us-east-2` is `ohio`, `us-west-*` is `oregon`); change either one to
   match the other. Free plans limit how many projects can
   be active per organization — check yours.
3. **Copy the connection string:** Supabase → **Connect** → **Session pooler** (host `aws-…pooler.supabase.com`, port
   **5432**, user `postgres.<project-ref>`). Not the _Direct connection_ (IPv6-only; Render is IPv4) and not the
   _Transaction pooler_ (it can't hold the `LISTEN` connection that connector sync uses).
4. **Make your password:** `pnpm auth:hash` → it prints `OWNER_PASSWORD_HASH=scrypt:…`.
5. **Render → New → Blueprint** → pick the repo. When asked, paste `DATABASE_URL` (step 3, with your database password
   filled in) and `OWNER_PASSWORD_HASH` (step 4). Render generates `SESSION_SECRET` and `API_TOKEN`; find `API_TOKEN`
   under the service's **Environment** tab.
6. **Bring your existing tasks** _(optional)_:
   ```bash
   CLOUD_DATABASE_URL='<the session pooler string>' ./scripts/push-db-to-cloud.sh
   ```
   then restart the web service. This _replaces_ Tasker's tables in that database; it refuses to run against a database
   that has other tables in it or lacks Tasker's migration history.
7. Open the service's `https://….onrender.com` URL and sign in.

**Supabase details**

- **TLS.** Supabase's certificate is signed by its own root CA, which a strict client rejects (`self-signed certificate`).
  `render.yaml` sets `DATABASE_SSL=no-verify`: the connection is encrypted but the certificate isn't checked. For full verification, download the CA from Supabase → Database Settings → SSL Configuration, delete
  `DATABASE_SSL`, and set `DATABASE_SSL_CA` to the certificate's contents (or its base64).
- **Data API.** Supabase exposes every table in `public` over an auto-generated REST API. This app never uses it, so on
  every boot it turns on row-level security (with no policies) for all its tables: the app connects as the table owner
  and is unaffected, anyone going through the Data API sees nothing. You can also switch the Data API off in Supabase.
- **Connections.** The pooler allows few, so `DATABASE_POOL_MAX` is `5`. The app holds no idle `LISTEN` connection unless
  a connector that needs one is running (Obsidian isn't, when hosted).
- **Inactivity.** I couldn't confirm from Supabase's docs whether free projects are paused when idle. If yours is, the app
  is down until you restore it — check your plan.

**Point things at it:**

- _Webhooks_ (other apps, mail rules, scripts): `POST https://<host>/webhooks/generic` with `Authorization: Bearer <API_TOKEN>`.
- _Claude (web, desktop, phone):_ Claude → Settings → Connectors → **Add custom connector**, URL
  `https://<host>/mcp/<workspace>` (Settings → Claude shows it). Each workspace has its own; at plain `/mcp` you pick one
  when you approve. Claude sends you to Tasker to sign in and **Allow** it (OAuth); Settings → Claude lists
  connected apps and disconnects them. Every Claude app on your account then has the tools.
- _Claude Code:_ `claude mcp add --transport http task-app https://<host>/mcp --header "Authorization: Bearer <API_TOKEN>"`
  (stateless HTTP; the same tools as the local server). Leave out `--header` to sign in with OAuth instead.

**Not available when hosted:** Obsidian sync (it needs the machine that has your vault) and a local LLM. To keep
**Fill with AI**, set `LLM_BASE_URL`, `LLM_MODEL` and `LLM_API_KEY` to any hosted OpenAI-compatible API.

**Prefer Render's own Postgres?** It only works on a paid plan. Add a `databases:` block to `render.yaml` and set
`DATABASE_URL` with `fromDatabase` (see Render's Blueprint spec); drop `DATABASE_SSL` there.

**Invite people:** in Settings, set your email (Account) and your name (Profile), then create an invite link under
**People** and send it yourself; the app sends no email. A link works once, for 7 days. Everyone sees and edits every team
and issue; admins also manage people and delete things for good. The inbox, reminders, favorites, checklist, agent chats,
connected Claude apps and calendar URL are each person's own. With `AGENT_PROVIDER=claude-code` the agent chat is the server
owner's only (it runs on their Claude plan); with the other providers everyone can use it, at the server's cost.

**Lost password:** an admin can create a reset link for anyone but the owner (Settings → People). The owner: run
`pnpm auth:hash` again, replace `OWNER_PASSWORD_HASH` in the host's settings and restart. That also clears your email, in case it was mistyped: sign in
with the new password (if an email is asked for, yours will do) and set it again in Settings. Restarting with the same value
doesn't undo a password you changed in Settings.

**Sign everyone out:** change `SESSION_SECRET`.

**New connectors** live in `packages/connectors/src/connectors/` — implement `webhook()` and/or `pull()`, register it in
`packages/connectors/src/index.ts`. See `CLAUDE.md` for the architecture.

## License

[MIT](LICENSE). The Claude icon is a trademark of Anthropic and is not covered by it.
