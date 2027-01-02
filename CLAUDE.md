# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**Tasker** (the name on screen; packages, database and repo keep `task-app`): a local-first, open-source issue tracker. People can be invited to a workspace, and can create their own. Goals that shape decisions:
speed, a simple data model (teams, issues, projects), lots of integrations with other apps,
local LLMs (Ollama / LM Studio), and Obsidian. The server is meant to run on the owner's Mac (so it can reach
Ollama and the vault), optionally reached from a phone over Tailscale.

## Monorepo Structure

pnpm v10 workspaces + Turbo. Node 22.

- `apps/server/` — Hono API + tRPC + Drizzle/Postgres + MCP server (stdio)
- `apps/web/` — React 19 + Vite + React Router (library mode) + Tailwind v4 SPA
- `packages/connectors/` — the `Connector` interface, the registry, and each integration
- `packages/shared/` — pure code all three need (`@task-app/shared/fuzzy-date`)

Ports: web `3100`, API `4100`, Postgres `5434` (chosen to stay clear of the usual defaults).

## Commands

```bash
pnpm go              # db:up + all dev servers
pnpm dev             # web + API via Turbo
pnpm db:up           # Postgres (pgvector) in Docker; db:stop / db:down / db:clean (wipes data)
pnpm db:generate     # after editing apps/server/src/db/schema.ts -> writes a migration
pnpm db:push         # apply schema directly (dev shortcut); db:studio opens Drizzle Studio
pnpm typecheck       # all packages
pnpm test            # unit tests: Obsidian merge/frontmatter (connectors) + auth (server), node:test
                     # (server files run one at a time: the opt-in *.db.test.ts files share one scratch DB)
pnpm auth:hash       # prompt for a password → the OWNER_PASSWORD_HASH setting (the owner's password)
docker build -t task-app .   # the production image (see Deploy below)
pnpm penpot:tokens [file]    # the Penpot design system's colors, from index.css (see Theming)
pnpm mcp             # run the MCP server on stdio (for MCP clients, not for humans)
```

Migrations are applied automatically when the API starts (`runMigrations()` in `apps/server/src/main.ts`).
A fresh database is seeded with one team, `TSK` ("Tasks"), so issues can be created immediately.

## Specs (OpenSpec)

`openspec/` holds spec-driven changes (CLI: `npm i -g @fission-ai/openspec`, Claude Code integration in
`.claude/commands/opsx/` and `.claude/skills/openspec-*`). `openspec/specs/` = current behavior contracts;
`openspec/changes/<name>/` = one proposed change (`proposal.md`, `design.md`, `tasks.md`, spec deltas);
`openspec/config.yaml` = project context and per-artifact rules. Flow: `/opsx:explore` → `/opsx:propose <idea>` →
`/opsx:apply` → `/opsx:archive` (which merges the deltas into `specs/`).

Use it for features and changes that cross the server, web and connectors (e.g. cycles UI, semantic search, new
connectors); skip it for small fixes. Specs hold behavior invariants; this file keeps architecture, commands and
gotchas. Don't duplicate between them.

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

Team → workflow states (typed: backlog/unstarted/started/completed/canceled) → issues, plus
projects (with milestones), cycles, labels, relations, comments. An issue's milestone must be in the issue's project —
enforced in `services/issues.ts` (picking a milestone sets the project; changing the project clears the milestone).
Milestones are ordered by hand (`sortOrder`, drag on the project page, `@dnd-kit/sortable`); `reorderMilestones()` takes the
project's full id list, like `placeIssues()` does for a day column. Issue identifiers (`TSK-12`) are `team.key` + a per-team counter
incremented inside the create transaction. `priority`: 0 none, 1 urgent, 2 high, 3 medium, 4 low.
`issues.description` is Markdown (it is what will sync with Obsidian).
Anywhere an issue is referenced (`ref`) it may be a uuid **or** an identifier — `resolveIssueId()` handles both.
**Moving an issue to another team** (`updateIssue({ teamId | teamKey })`, `moveToTeam()`; "Move to team…" in the issue's "…"
menu) gives it that team's next number, plus the status of the same name (else type) there and the same label
names as that team's labels; the cycle is dropped. The old identifier keeps resolving: `resolveIssueId()` falls back to the
`team` history rows, whose `from`/`to` carry the identifiers — so those rows are never coalesced, and must not be deleted.

### Activity history (`services/history.ts`, `history-diff.ts`, web `components/IssueActivity.tsx`)

`issue_history` records each change to an issue (created, team, status, title, description, priority, due date, project,
milestone, labels, deleted/restored, links added/removed) with a `source` like `comments.source` (`user`, `mcp`, or a connector id) and the person it was for
(`user_id`, null for webhooks and automations) — `createIssue`/`updateIssue` take both as an `Actor`, their last argument. Reads
replace `user_id` with `by: { id, name } | null` (`withPeople`, the current name, deactivated people too); the web's `actorName`
turns that into "You", "Sam" or "Claude (Sam)". Writers snapshot the issue before the write and `recordChanges()` diffs it after, inside
the same transaction, so every path (tRPC, MCP, connectors, the week board's `placeIssues`, `upsertFromExternal`) is
covered without per-field bookkeeping. `from`/`to` are display snapshots (a status's name, not its id) so the timeline
survives renames and deletes. A burst of edits to one field by one person through one source (`sameActor`) within 5 minutes updates the newest entry
instead of adding one (Obsidian autosaves every ~2s), and a burst that ends where it started deletes it. The diff is
pure and unit-tested (`history-diff.test.ts`). Issues from before the table have no `created` row; `getIssue` synthesizes one, by the owner.

### Connectors (`packages/connectors`)

A connector implements `pull()` and/or `webhook()` and receives a `ConnectorContext` — it never touches the
database. `ctx.upsertIssue()` dedupes on `(connector id, externalId)` via the `external_links` table, and on a
re-sync only refreshes title/description/url; it never overwrites status/priority the user changed.
Register new connectors in `packages/connectors/src/index.ts`. Endpoints: `POST /webhooks/:id`,
`POST /connectors/:id/pull`, `GET /connectors`. Set `API_TOKEN` to require a bearer token on them.
`generic` is a catch-all webhook: anything that can POST JSON can create tasks.

**Long-running connectors** implement `start(ctx)` (called once at boot by `services/connector-runtime.ts`; a
throw only marks that connector as errored). `ctx.issues` gives them list/get/create/update and `onChange`;
`ctx.env` is the server environment; `ctx.setStatus()` feeds the Settings page. Such a connector works in **one** workspace, named by the
environment variable in its `workspaceSetting` (unset = the first; wrong = an error in Settings, not started). Read a status with
`connectorStatus` and sync with `pullConnector` (`connector-runtime.ts`), which know where it runs. `pull()` doubles as "Sync now"
and as the re-sync after the LISTEN connection drops.

**Change events go through Postgres `LISTEN/NOTIFY`** (`services/events.ts`), not an in-memory emitter, because
issues are also changed by the MCP server (Claude), which is a separate process. `notifyIssue()` is called inside
the write transaction (delivered only on commit). Anything that writes issues must go through the service layer so
the event fires.

### Obsidian connector (`packages/connectors/src/connectors/obsidian/`)

Two-way sync between issues and notes in `<vault>/<OBSIDIAN_FOLDER>` (default `Tasks`), enabled by setting
`OBSIDIAN_VAULT_PATH` in `.env`. Note = `TSK-12 Title.md`; frontmatter `id`, `aliases`, `status`, `priority`
(word), `due`, `labels`; body = description. Layout: `note.ts` (parse/render, pure), `merge.ts` (three-way
per-field merge, pure), `index.ts` (fs + chokidar + the sync engine). Invariants — don't break these:

- **Idempotent writes.** `renderNote` returns the original bytes when the note already matches; a sync that changes
  nothing writes nothing. This is the only thing preventing a watcher ↔ DB feedback loop.
- **Never destroy user data.** Deleting a note never deletes the issue (it is only re-created on the issue's next
  change); deleting an issue (to the app's trash) moves the note to `<vault>/.trash`, and restoring it re-creates the note; a note whose frontmatter fails to parse is left
  untouched; writes are atomic and abort if the note's mtime changed since it was read.
- **Merge, don't overwrite.** `base` (last-synced snapshot, persisted in `connector_state`) lets each field be won by
  whichever side changed it; same-field conflicts go to the more recently modified side.
- Unknown properties and YAML comments in a note are preserved (`yaml` Document API).
- **A note read as empty may be one being saved** (editors empty the file, then write it): read notes with `readNote`, which looks again,
  and never take a missing `id` from an earlier read.
- **One folder, one workspace** (`OBSIDIAN_WORKSPACE`): `.task-app-workspace` in the sync folder holds the workspace's id, and a folder with
  another's notes is refused, because both can have a TSK-12. Subfolders marked for another are skipped (scan and watcher). An unmarked
  folder with issue notes is only the first workspace's, and only if its saved state tracks most of them (`claimFolder`).
- **Images** (`images.ts`, pure): an issue's `![alt](/files/<id>)` is `![[file|alt]]` in its note. `base` and every comparison use the
  issue's form, so an embed is never an edit; what can't go there and back exactly stays as it is. The app's images are written to
  `<folder>/attachments/` (copies: never read back, never deleted); a file the user embeds is uploaded once, and again when its contents change. Which file is
  which image is in `connector_state`, saved before a note or issue mentions it.
- **An embed that came with the issue's text uploads nothing** (`theirs`, also inside code): a webhook or a colleague could otherwise name a
  private file of the vault and get it. The user's own that aren't uploaded yet are remembered (`missing`) before the issue has them.
- Guarded: refuses a vault path without `.obsidian/`, and a sync folder equal to the vault root.

### Workspaces (`services/scope.ts`, `scoped.ts`, `workspaces.ts`, `server-admin.ts`, `isolation.db.test.ts`, web `lib/workspace.ts`, `WorkspaceSwitcher`)

Each workspace has its own teams, issues and people. The data from before there were several is the **first workspace**, with a
fixed id (`FIRST_WORKSPACE`) and address (`main`). Anyone with an account can create one (`createWorkspace`) and owns it.

- **Every service function on workspace data takes a `Scope`** (`{ workspaceId }`; an `Actor` is one), never defaulted. The few
  jobs that cover all workspaces say `…Everywhere` in their name and act on each row in its own.
- **The compiler can't see that a query uses its scope.** Every query carries a filter from `scoped.ts` (`inWorkspace`, or
  `ofWorkspaceTeam` / `ofWorkspaceProject` for rows reached through a team or project), or works on an id a scoped lookup
  returned — never on an id straight from a client. That includes ids stored in JSON (triage rules, suggestions). An id from
  elsewhere gets the same error as one that doesn't exist.
- **`isolation.db.test.ts` calls every tRPC procedure and tool from one workspace with another's ids.** A new procedure or tool
  fails it until it has a case: add one per id its input takes. New tables need `workspace_id` or a parent that has it.
- **Which workspace** (`auth.ts`, `requestAuth`): the `X-Workspace: <slug>` header, else the first; an unknown one and one you
  aren't in give the same 404 (and one web page, `NoAccess`). An OAuth token carries its own. Outside the web app
  the lookup is `serverOwnerWorkspace(slug)`: a workspace the server owner is in, else null (refuse; never fall back to the first).
  Webhooks, `/connectors/:id/pull` and `/calendar.ics` take `?workspace=<slug>`, MCP `/mcp/<slug>`; the stdio server is the first's only.
- **Deleting a workspace** (`services/delete-workspace.ts`, Settings → General) is its owner's alone, by typing its name, and permanent. Refused
  for the first workspace, for one a long-running connector works in, and for the owner's only one. A new table with a `workspace_id` goes in its
  `CONTENTS`, or `workspaces.db.test.ts` fails if the test puts a row in it: add one there too.
- **Server owner ≠ workspace owner.** The server owner sees every workspace's name and every account (`server-admin.ts`, Settings →
  Server) and can suspend accounts, but can't open a workspace they aren't in. `claude-code` (their Claude plan) answers nobody else.
- **Web:** the workspace is the router's `basename` (`/w/<slug>`), read once at load; switching is a full page load
  (`openWorkspace`), so no cached data or chat carries over. Routes and `<Link>`s never mention it. **A full link to copy or open
  elsewhere is `appUrl('/issue/TSK-12')`, never `location.origin + path`**, and any `fetch` to the API sends `workspaceHeaders()`.
  localStorage that belongs to a workspace (tabs, open chats, recent issues, folded rows) uses `workspaceKey()`; theme and sidebar
  size are shared. Links without a workspace redirect to `/w/main`; `/` opens the one last used. `/join` and `/connect` stand outside
  any (no `basename`, no header). `/new-workspace` works in both; it and `/invite` (the step after creating) stand outside the tabs and `Layout`.
- **Picture** (`workspaces.image`, a small `data:` URL like an assignee's, Settings → General, admins): comes with the session's
  `workspaces`; draw it with `WorkspaceIcon` (no picture = the name's first letter). The Tasker logo is the app's, not a workspace's: it
  opens `HelpMenu` (shortcuts, settings, log out) at the bottom of the sidebar, on the settings pages too.
- The Obsidian _plugin_ setting still reaches only the first workspace, so it is hidden in the others.
- In a test, pick a team with `listTeams(USER)`, not `select().from(teams)`: other tests leave other workspaces behind.

### Auth and accounts (`apps/server/src/auth.ts`, `auth-core.ts`, `services/users.ts`, `invites.ts`, `routes/auth.ts`, web `AuthGate`, `JoinPage`, `PeopleSettings`)

People have accounts (`users`: email, scrypt hash, `session_version`, `is_server_owner`) and are in a workspace through a **membership**
(`memberships`: role `owner | admin | member`, `deactivated_at`). Everyone in a workspace sees and edits everything in it; a
role only decides who manages people and deletes for good. Exactly one owner per workspace (partial unique index), who can't be
demoted, deactivated or reset. The **server owner** is the account `OWNER_PASSWORD_HASH` controls. A person's name lives on
their `assignees` row, one per workspace; **never return a `users` row to a client**. Accounts are deactivated, never deleted
(`users.suspended_at` = suspended everywhere).
**Opt-in:** with no `OWNER_PASSWORD_HASH` there is no login and every request is the owner; with `NODE_ENV=production` the
server _refuses to start_ without `OWNER_PASSWORD_HASH`, `SESSION_SECRET` and `API_TOKEN` (fail closed — see `env.ts`).

- **Pick the procedure by audience** (`trpc/trpc.ts`): `procedure` (session or API token), `sessionProcedure` (a
  browser session; required for anything personal, so the API token can't open the owner's), `adminProcedure` (people, `purge`,
  initiative delete, workspace rename), `accountProcedure` (a session, whatever the workspace: creating one, and `/connect`'s; only `ctx.account`),
  `serverOwnerProcedure` (`apiAccess` and `server.*` only). All but `accountProcedure` have
  `ctx.person` (in this workspace) and `ctx.actor`. There is no
  unauthenticated procedure; if one is ever needed, name it `publicProcedure` explicitly and say why. `useRole()`
  (`lib/auth.ts`) hides what the server would refuse; it is never the check.
- **`API_TOKEN` acts for the server owner**, so anything that reveals it must stay `serverOwnerProcedure`, for good.
- **Sessions** are a signed cookie `{ uid, v, exp }` (HttpOnly, SameSite=Lax, Secure in production, 30 days), checked against
  the account on every request. Raising `session_version` signs a person out everywhere (password change, reset,
  losing their last workspace); changing `SESSION_SECRET` signs out everyone.
- **`OWNER_PASSWORD_HASH` seeds the owner's password** at boot (`applyOwnerPassword`), once per value (`seed_hash`): a
  password changed in Settings survives restarts, and setting a new hash is the way back in after losing it; it also clears the
  owner's email (never verified, so it may be a typo). While the owner has no email, an address nobody else has signs in as
  the owner (`signInAccount`), and the login page asks for the password alone if there is no other account (`passwordOnly`); inviting requires an email, and an owner still called "Me" is named after it (`nameOwner`).
- **Invites and resets** (`account_links`): single-use `/join#<token>` links an admin sends themselves (no email service),
  7 days / 24 hours, stored as SHA-256 hashes, consumed by a conditional `UPDATE` inside the join transaction (a taken name
  rolls back, so the link still works). Unused ones die with their creator's admin role or access. An invite is for one workspace; an
  email with an account joins with it (signed in as that person, or its password, which counts towards the limits). An admin may reset
  only someone whose every active workspace they administer (`mayReset`, checked when the link is made **and** used); else the server owner.
- **Removing** someone (`deactivate`) ends one membership; their sessions end only with the last. Lock the account first (`lockAccount`).
- **Who did it** (`services/actor.ts`): every service that writes takes a required `Actor` (`{ workspaceId, source, userId }`), never
  defaulted. Routers pass `ctx.actor` (the API token acts for the owner; `ctx.person` is that person), tools their `ctx`;
  Obsidian, `/mcp` and the stdio server act for the server owner (`ownerActor`), webhooks and automations for nobody (`userId: null`).
- **What is personal is one's own per workspace, whatever the role:** the inbox (marks, subscriptions), reminders, favorites and
  folders, the checklist, agent chats, connected apps and the calendar URL. Their services take a `PersonScope` (or `PersonActor`)
  and every query filters with `ofPerson` (`scoped.ts`), including those that already have an id; another's id gets the same
  error as a missing one. `personal.db.test.ts` tests it with two people in one workspace: add to it with a new personal table.
  In a test, `USER` has no person: use `await owner()` (`test-actors.ts`, after the migrations).
- **Two credentials, two audiences.** Browser → session cookie. Machines → `Authorization: Bearer API_TOKEN` (`/webhooks/*`,
  `/connectors*`, `/mcp`, and plain `procedure`s on `/trpc`). A session doesn't open the webhooks. A third, read-only one:
  `?token=CALENDAR_TOKEN` for `/calendar.ics` (calendar apps can't send headers).
- Password guesses are rate-limited per address (8 failures / 15 min, keyed by the last X-Forwarded-For hop) and per account
  (40, from all addresses). `takeAttempt` counts **before** the slow scrypt check; a success refunds only its own attempt from
  the address, never clears it. An unknown email costs the same scrypt as a wrong password.
- Changing a password by any route (`setPassword`) cancels that account's unused reset links.
- Web: `useRole()` has `isAdmin` (this workspace) and `isServerOwner` (Server settings, the Obsidian plugin's token).
  `AuthGate` wraps the routes except `/join`; any UNAUTHORIZED response flips it to the login screen (`showLogin`).
  Signing in drops the previous person's cached data (`signedIn`); what localStorage keeps for a person (open chats, open pages,
  recent issues) is forgotten when somebody else signs in (`lib/lastPerson.ts` — add new such keys there). 401/403/404/400 are never retried (retrying a 401 delays
  the login screen ~7s).

### Deploy (`Dockerfile`, `render.yaml`)

Every push runs `.github/workflows/checks.yml` (format, types, all tests with a database, build), and Render deploys `main` only when it
passes (`autoDeployTrigger: checksPass`).

One image, one process: the API also serves the built SPA (`main.ts` mounts `apps/web/dist` when it exists), so
there's a single origin and no CORS. Migrations run on boot. `render.yaml` is a Render Blueprint: **one web service
(Docker runtime, free plan by default) and no database block — the database is a Supabase project created by hand**
(Render's free Postgres expires after 30 days). The image was chosen over Render's Node
buildpack because it can be built and run locally exactly as deployed. Hosted, Obsidian sync and Ollama don't apply
(they need the machine with the vault/model); `/mcp` is the HTTP MCP endpoint (bearer `API_TOKEN` or an OAuth token,
stateless, only mounted when `API_TOKEN` is set). The agent chat works hosted with `AGENT_PROVIDER=anthropic`
(+ `AGENT_MODEL`, `ANTHROPIC_API_KEY`); `claude-code` there would need `CLAUDE_CODE_OAUTH_TOKEN` and the Agent SDK's
linux native binary (an optional dependency) in the image — untested. `scripts/push-db-to-cloud.sh` copies the local DB (schema + data +
migration history) to the hosted one.

- **Self-hosting** (`selfhost/`, guide `docs/self-hosting.md`): the same image with Postgres and, by the `https` profile, Caddy, on
  one server. `selfhost/taskapp` is the only entry point (setup, backup, restore, update, password; the rest goes to
  Docker Compose). It must run on bash 3.2 and need nothing but Docker, git and openssl. A restore goes into a new database that is then
  renamed, so a bad file changes nothing. Its project and volumes are `taskapp-selfhost`, apart from development's.
- **Releases**: the root `package.json` version + a `## x.y.z (date)` section in `CHANGELOG.md` (plain language, for the people using it),
  pushed to `main`, then `scripts/release.sh x.y.z` once the checks pass (it makes the tag and the GitHub release). `taskapp update` installs the
  newest `vX.Y.Z` tag, only ever forwards. `services/updates.ts` asks GitHub for the releases when Settings → Server is opened (cached a day,
  `UPDATE_CHECK=off`). Publishing is public and the owner's call: draft the entry, never publish without their yes.
  **Every change people can notice goes under `## Unreleased` in `CHANGELOG.md`, in the same commit** (New / Changed / Fixed), small ones too.
- **Contact support** (`services/support.ts`, `@task-app/shared/support`, web `SupportDialog`): a public GitHub issue, without the sender's name.
  With `GITHUB_SUPPORT_TOKEN` the server files it (5 per person in 15 minutes); without one, as on others' servers, the web opens GitHub with it filled in.
- **Claude connector (OAuth)** (`services/oauth.ts`, `oauth-core.ts`, `routes/oauth.ts`, web `routes/ConnectPage.tsx`):
  claude.ai custom connectors can't send a fixed header, so `/mcp` also accepts OAuth access tokens. Discovery at
  `/.well-known/oauth-protected-resource[/mcp]` and `/.well-known/oauth-authorization-server` (URLs built from the
  request's origin, `lib/public-origin.ts`), open dynamic client registration, PKCE S256 only, public clients, one
  scope (`tasks`). `/oauth/authorize` validates and redirects to the SPA's `/connect` (inside `AuthGate`, so sign-in
  comes first); Allow is the tRPC `oauth.approve` (session-guarded) — consent never happens without the session.
  A token acts for **whoever approved it** ("me", the attribution, their checklist), and is refused, on use and on refresh, while they
  have no access. Two people can connect the same client; disconnecting ends only one's own tokens (the client goes with the last).
  **A connection is for one workspace:** the one in the address (`/mcp/<slug>`, read from the `resource` parameter, which decides; each address is
  its own issuer, with `/oauth/authorize/<slug>`, for clients that send no `resource`), else the one picked on the consent page. A token at another workspace's address gets 403, and so does one whose approver has left the workspace.
  Codes/tokens are stored as SHA-256 hashes; access 1h, refresh 90d and rotated on use (consumed by a conditional
  `UPDATE`, so a replay fails). Settings → Claude lists and disconnects clients (deleting the client cascades).
  Mounted only with `API_TOKEN`, like `/mcp`. Vite proxies `/mcp`, `/oauth`, `/.well-known` with `changeOrigin:
false` so the metadata points back at the dev web port. Behavior spec: the OpenSpec capability `mcp-connector`.
- **Use Supabase's Session pooler string** (port 5432, IPv4). Direct is IPv6-only (Render is IPv4); the transaction
  pooler can't hold `LISTEN`.
- **TLS / pool** (`db/connection.ts`): `DATABASE_SSL` (`no-verify` | `disable`), `DATABASE_SSL_CA` (PEM or base64 —
  verified TLS), `DATABASE_POOL_MAX`. One `pgConfig` feeds both the pool and the LISTEN client. With an explicit setting
  the URL's `sslmode` is stripped, because node-postgres gives the URL priority — and current `pg` treats
  `?sslmode=require` as verify-full, which rejects Supabase's self-signed CA (`DEPTH_ZERO_SELF_SIGNED_CERT`).
- **Data API lockdown** (`db/migrate.ts`): when the `anon` role exists (Supabase), every boot enables RLS, with no
  policies, on all `public` tables. The app is the table owner, which is exempt; the auto-generated REST API sees
  nothing. Idempotent, covers tables added later, no-op on any database without `anon`.
- **`LISTEN` is lazy** (`services/connector-runtime.ts`): opened only if a connector returned a stop function. A
  connector that isn't running (disabled/misconfigured) must return nothing from `start()` — returning a stop function
  is what says "I'm running". Hosted, that means zero idle LISTEN connections.
- **The copy script refuses** any target that has tables but no Drizzle migration history, or tables that aren't Task
  App's, so a wrong URL (e.g. another app's Supabase) can't be `--clean`ed.

### Theming (`apps/web`)

Settings is one page per topic (`/settings/:section`, listed in `lib/settingsPages.ts`; content in `SettingsPage`). While a tab is on one, or on
a team's settings (`isSettingsPath`), the sidebar is `SettingsSidebar`: Back to app (the tab's page before), a search, the pages, the teams. **A new page is
one entry in `SETTINGS_GROUPS` plus one in `CONTENT`**; `only` hides it from who can't use it (never the check). A phone gets the list at `/settings`.
The section that leads a page has the `h1` (`SETTINGS_TITLE`). Anything about `.env` is shown to the server owner only.

Two independent choices on `/settings`: **Appearance** (light / dark / system) and **Theme** (Default / Cartoon / Console),
stored separately so switching theme keeps the appearance. Colors are CSS variables in `src/index.css` (`:root` = light,
`:root[data-theme='dark']`), exposed to Tailwind through `@theme inline` as semantic utilities. The names are
**shadcn/ui's** (`bg-background`, `text-foreground`, `text-muted-foreground`, `bg-primary`, `text-destructive`,
`border-border`, …) so `shadcn add` output works unedited; `panel`/`raised` (surface levels),
`scrim` (the dialog backdrop, dark in both themes) and `started`/`completed`/`urgent` are ours. Mind the shadcn meanings: `muted`/`accent`/`secondary` are _surfaces_
(hover, subtle fills), `muted-foreground` is the dimmed _text_, `primary` is the brand indigo. shadcn's `dark:` variant
is wired to `data-theme` (`@custom-variant` in `index.css`), not a `.dark` class. **Never hard-code a color in a
component** — use a token, or add one for both themes. `data-theme` is set by an inline script in `index.html` before first paint (no flash) and then owned by
`src/lib/theme.ts`; keep the two in sync. localStorage: `theme` = the appearance ("system" = absent, the key kept its old name
so choices carried over), `theme-name` = the theme ("default" = absent). A theme other than Default also sets `data-skin` on
`<html>`. Both `theme.ts` and the inline script migrate the old `theme: crt` (Retro used to be an appearance) to Console.
Status icons are colored by state _type_ via tokens; `workflow_states.color` is currently unused by the UI.

**Penpot** (`src/design/`): the design system's color tokens are worked out from `index.css`, which is the source; change a color there, never
only in Penpot. `pnpm penpot:tokens` prints them; given a file of Penpot's tokens (Tokens → Export, as one JSON file) it lists what differs. It never writes to Penpot,
and **don't import its output there**: an import replaces every token, sizes and fonts included. Tints made with classes (`bg-destructive/8`) are in `RECIPES`, and
a test fails when a class named there is gone from its component: update the recipe, then Penpot.

**Console** (`console`; internally still `crt`, and formerly the "Retro display" appearance): an always-dark theme built from one
phosphor color — Settings disables Appearance while it's on. It is `data-theme='dark'`
(so `dark:` variants keep working) plus `data-crt=<amber|green|white|ice|orange|cyan|red>` and, optionally,
`data-crt-accent` on `<html>`; options persist in `crt-phosphor` / `crt-accent` (defaults = absent), and the inline script in
`index.html` mirrors `lib/theme.ts` for them too. The palettes live once in `index.css` (`--crt-fg/-bg/-acc`), also on
`[data-phosphor]` so the Settings swatches paint themselves from CSS. Every semantic token (`started`, `completed`, `urgent`,
`destructive`) is the phosphor color, so **meaning must never rest on color alone** — status/priority/health icons differ by
shape, and integration states by shape (`Circle` / hollow / `CircleX`). Without the accent, `.text-destructive` becomes reverse
video (rule in `index.css`); with it, `destructive` and `urgent` become `--crt-acc`. New UI that signals a problem should use
`text-destructive`/`bg-destructive` (not a raw color) and carry text or a shape too, or it vanishes in the monochrome variant.
The theme also swaps the font to mono, squares the radius, and adds glow and scanlines (`body::after`, pointer-events none).

**Cartoon** (`data-skin='cartoon'`): a cartoon theme, in light ("Daytime", purples)
and dark ("Bedtime", a night sky). Tokens are two blocks in `index.css`, plus `--ink` (sprite outlines, always
dark) and `--ink-line`/`--ink-shadow` (the UI's outlines: primary/outline buttons, popovers, dialogs, the checked settings
card — hard offset shadows). Text is hand-lettered (Patrick Hand, `--font-sans`, with `text-sm`/body bumped to 14px because
it runs small); headings (`h1`–`h3`) are Fredoka. On desktop the main panel is a **manila folder**: the open-tabs strip
(`TabBar`, `[data-folder-tabs]`) stands on the sky as folder tabs and the `<main>` is the folder; the surface tokens are
re-tinted to manila inside `[data-main-panel]` only, so portaled popovers/dialogs stay paper. Inside the folder (`[data-folder]`,
padding + ink outline) the scrolling `<main>` is a sheet of ruled paper (its own token block; the rules are a `local`
background so they scroll with the page), and the properties column of the issue/project/initiative pages
(`aside[data-properties]`, `self-start`) is a taped, slightly rotated sticky note with yellow tokens. The rest is pixel art:

- **Sprites** live in `lib/pixelArt.ts` as character grids with a palette of tokens (`'var(--started)'`, `currentColor`), so
  they follow light/dark; `components/PixelSprite.tsx` draws them as crisp SVG runs. Components switch with `usePixelArt()`:
  status / project status / priority / milestone icons (`Icons.tsx`), sidebar nav icons (`NavIcon` in `Layout.tsx`), activity
  avatars (`Actor`), `components/Loading.tsx` (hourglass; use it instead of a bare "Loading…"), the empty inbox's window, and
  the Appearance cards. A new pixel icon keeps the vector icon's size (7×7 at 2× = 14px).
- **CSS-drawn sprites** (`lib/pixelImages.ts`, installed from `main.tsx`): sprites built as SVG data URIs per mode with
  literal colors (a data URI can't read CSS variables), exposed as `--sprite-*` variables for `index.css`. The sidebar's
  current page sits in the sky's `CLOUD` (in `pixelArt.ts`, shared with `sky.ts`), every pixel 3×, drawn by the row's
  `::before` with its shoulder stretched across the row by `border-image`.
- **Sky** (`components/SidebarSky.tsx`, drawing in `lib/sky.ts`): a canvas behind the whole app frame (`[data-app-frame]`,
  `relative isolate`, canvas `-z-10`, desktop only), so it shows through the pinned sidebar and in the gutters around the main
  panel (`[data-main-panel]`, an ink-outlined card on the landscape); the floating (collapsed) sidebar draws its own. Sky on top,
  field below, in four palettes (mode × day/night); seeded, so redraws don't reshuffle. Scenery stays below the pinned
  sidebar's `[data-sky-clear]` (the teams block) so nothing sits behind nav text, and the sun/moon, clouds and fence stay in
  the sidebar's column (`sceneryLeft`/`sceneryWidth`) — elsewhere they'd be behind the panel. The sky is drawn with row rects,
  not per-pixel, since it fills the window. `[data-sidebar-footer]` gets a paper panel over the field. Day/night follows the clock between two user-set times (`sky-day` / `sky-night`, default 07:00 / 19:00, re-checked
  each minute by `useSkyTime`) or is pinned (`sky` = `day` | `night`).
- **Cursors** (`lib/pixelCursors.ts`, installed once from `main.tsx`): SVG data URIs built from the cursor sprites, in one
  unlayered stylesheet scoped to `data-skin='cartoon'`. Every element gets the arrow, then keywords are mapped by selector
  (links/buttons/roles and `.cursor-pointer` → glove, text fields → I-beam, `.cursor-grabbing` → fist, `aria-busy` → hourglass,
  disabled → `not-allowed`). A cursor can't be read back in CSS, so **new UI that needs a non-arrow cursor must use a Tailwind
  `cursor-*` class or a matching element/role**, or it shows the arrow here. The week board puts `cursor-grabbing` on the board
  and the drag overlay while a card is held.

On desktop the open tabs (`TabBar`) float as rounded pills on the app frame, above the card the page is on (`[data-page-card]`: page
and `AgentBar`), both in `[data-main-panel]`. Cartoon turns the strip back into folder tabs that join the folder below.

### UI components (`apps/web/src/components/ui/`)

shadcn/ui (`radix-nova` style, Radix primitives, `apps/web/components.json`), used for a dense, quiet look.
The components are copied into the repo — **edit them freely** (density, radius, overlay are ours to tune), but add new
ones with `pnpm dlx shadcn@latest add <name>` from `apps/web` and then run `pnpm format`, since the CLI writes
double-quoted, semicolon-less code. The `@/` alias maps to `apps/web/src`. `cn()` comes from the `cn` package (shadcn's
clsx + tailwind-merge replacement) — there is no `lib/utils.ts`. Radius is one knob (`--radius` in `index.css`) with few steps: `sm`/`md` 4px, `lg` 8px, `xl`/`2xl` 12px, `3xl`/`4xl` 16px.

**Density, keep new UI on this grid:** body text is 13px — `--text-sm` is redefined to 13px/20px in
`index.css`, so `text-sm` (and every shadcn component) follows; `text-xs` stays 12px, and `text-2xs` (11px) is the smallest there is.
A page's title in its header bar is `text-title font-semibold` (15px). Controls are 28px (`Button`
default, `Input`), 24px `sm`, 20px `xs`, with 14px icons. Page headers are `h-10 px-4`; sidebar rows
`h-7`; list group headers `h-8`, list rows `h-9`; palette rows 28px. Gutters are `px-4`, not `px-6`. Section labels
are sentence case, not uppercase. Dates in lists are short (`Sep 21`, full ISO in `title`). Dividers use `--border`
(quiet); `border-input` is a control's edge and reads `--control` (3:1 in every theme), while `bg-input` reads the quieter `--input`
— don't swap them.

Prefer these over hand-rolled markup — there is no longer a raw `<button>`, `<select>`, pill `<span>`, `title=`
tooltip, or peer-checked native radio anywhere in the app:

- **Layout breakpoints are `desk:` / `phone:`, never `md:` / `max-md:`** (`@custom-variant` in `index.css`, same rule as `useIsPhone()`): phone = narrow _and_ touch, so a desktop browser zoomed to 400% keeps the desktop layout. After `shadcn add`, rewrite `md:` → `desk:` and `max-md:` → `phone:` in the new files.
- **A button that deletes** is `destructive-solid` when it is the last step (in a confirmation) and `destructive` (pale) when it opens one.
  Red tints stay at most 12% in light and 16% in dark, or the text on them drops under 4.5:1.
- **Reduced motion** is one rule in `index.css` for all CSS animations and transitions; an animation in JavaScript has to check the setting itself.
- `Button` (`variant`, `size`), `Input`, `Textarea`, `Dialog`, `Popover`, `Command*`, `Badge`, `Tabs*`, `Tooltip*`,
  `RadioGroup*`, `Kbd`/`KbdGroup`. There are no native `<select>`s: use a picker.
- **Toasts** are sonner (`ui/sonner.tsx`, hand-written from shadcn's because its registry may be unreachable; theme from
  `lib/theme.ts`, not next-themes), mounted once in `main.tsx`: bottom-right, or top-center on phones (the bottom is the
  tab bar / comment composer). `import { toast } from '../lib/toast'`. **A failed mutation toasts by itself**
  (`MutationCache.onError`, never for UNAUTHORIZED): give it `meta: { errorToast: "Couldn't …" }` for a specific title,
  or `meta: { errorToast: false }` when it shows its own error (forms: the create dialogs, login, composers) — so don't
  add an inline error banner for a mutation that isn't a form. Use success toasts sparingly, for results you can't see
  (reminder set) or can undo (`action: { label: 'Undo', onClick }`, like the inbox's archive).
  Creating an issue shows an "Issue created" toast (`toastIssueCreated`, `components/IssueCreatedToast.tsx`):
  View issue, copy link / ID on hover, and ⌘⌥O opens the newest one's issue.
- An empty page is `EmptyState` (`components/EmptyState.tsx`): what the page is for and the first step, not a bare line of text.
- Dialogs that must control focus (the palette hands focus to the next dialog from `onCloseAutoFocus`) use
  `Dialog`/`DialogContent` directly rather than `CommandDialog`, which doesn't pass those props through.
- `Tooltip` needs `TooltipProvider` once at the root (`main.tsx`); it's not per-component.
- `ViewSwitch` drives `Tabs` from the route, not internal state: each `TabsTrigger` wraps a `NavLink` via `asChild`,
  with `value` derived from `pathname` — `onValueChange` navigating instead would lose right-click-to-open and
  back/forward. `Tabs`/`Badge`/`Tooltip` all rely on Tailwind v4's built-in `data-active:`/`data-checked:`/etc.
  variants, which match _either_ a literal boolean attribute _or_ the Radix `data-state=<name>` value — no
  `@custom-variant` needed, unlike `dark:` (which does need one, since `data-theme` isn't a `data-state`).
- The theme switcher is `RadioGroup` + `RadioGroupItem`, each item `sr-only` under a styled `<label>` card (same
  hide-the-control, style-the-label trick the old native radio used) — `peer-data-[state=checked]:`, not
  `peer-checked:`, since Radix exposes state via `data-state`, not a real `checked` property.
- `InlineInput`/`InlineTextarea` (`components/InlineField.tsx`) are `Input`/`Textarea` with the chrome stripped, for
  the borderless title/description fields on the four create/detail pages — don't reintroduce a raw
  `<input>`/`<textarea>` for these. **Gotcha:** the base `Textarea` auto-grows (`field-sizing-content`), which makes
  an _empty_ field collapse to ~1 line instead of opening at its `rows` — `InlineTextarea` pins `field-sizing: fixed`
  back via an inline `style`, not a class, because a Tailwind arbitrary-property class (`[field-sizing:fixed]`) loses
  the cascade to the base component's named utility class regardless of source order.

**Pickers** (`components/Picker.tsx`, `components/IssuePickers.tsx`): searchable popovers (Popover +
Command). `Picker` takes a trigger as `children`; `PickerField` is `Picker` plus a built-in trigger showing the current
option, as `variant="field"` (full-width, for forms) or `variant="icon"` (icon-only, for list rows; `label` and
`shortcut` feed its tooltip). `StatusPicker` and `PriorityPicker` each render one `PickerField`. `StatusPicker` fetches
the team's statuses on first open with `queryClient.fetchQuery`, not `useQuery`: a list has a picker on every row, and an
observer per row would all be notified on each cache update. Search is plain substring on label/keywords, not cmdk's
fuzzy default. On phones (`useIsPhone()`) `Picker` opens a modal card instead of the popover
(`PickerModal`: `title` heading — `PickerField` passes its `label` —, close button, big rows, a check on the current
value; a search-to-filter pill only with `searchable` — project, milestone and team, the lists that grow — because it
takes focus and brings up the keyboard; status and priority are quicker to tap without). The card is `PhoneModal` +
`PhoneModalSearch`, exported for other phone pickers (`TeamIconPicker` uses them); a searchable one is pinned to the top
(`anchor="top"`) so filtering moves only its bottom edge; its scrolling part takes `phoneModalScrollProps` (a drag blurs the search field, closing the
keyboard like an iOS list, since with the keyboard up iOS pans the page under the card instead of scrolling the list;
`overscroll-contain`); the trigger becomes a `Dialog.Trigger asChild`, so the
same forwarding rule applies. Give a picker a `fallback` for a value that may not be in `options` (loading, gone): the detail page's
project field uses the issue's own `project`, so it is right even if the project list never loads. The trigger passed to `Picker` must forward its
props and ref to a DOM node (`Button` does): `PopoverTrigger asChild` injects the click handler and aria attributes,
and a wrapper component that drops them yields a button that silently does nothing (`IconTrigger` spreads its rest
props for this reason). `IconTrigger` also wraps its `Button` in a `Tooltip` (for the icon-only variant's hover
hint) — that's a _second_ `asChild` layer, one further in (`TooltipTrigger asChild` around the same `Button`), and it
composes cleanly with the first: Radix merges the two sets of injected handlers rather than one clobbering the
other, so both the popover's click/aria-expanded and the tooltip's hover/focus behavior keep working. **Labels** use `LabelPicker` (`components/Labels.tsx`), not `Picker`: multi-select (a pick toggles and stays open), a
colored dot per label, the labels applied as of opening listed first above a divider (order frozen while open so rows
don't jump), and "Create label …" for a query that names none. It edits names (the server creates unknown ones);
`scope` = `{ teamId }` (issue labels) or `'initiative'` only fetches the offered labels and their colors. `label.list`
(`listLabelsFor`) offers every team's labels, the team's own chain first; picking another team's makes a same-color copy.
`LabelsChip` (phone) and `LabelsField` (desktop sidebar pills + "+", or `variant="field"` in a form) are its triggers.
**Label groups** (`labels.isGroup` / `parentId`, one level, same team): a group is never applied (`labelIdsFor`
refuses its name from the web/MCP, and drops it from connector input and team moves so it can't block a sync or a move) and its labels are exclusive on an issue — the picker swaps siblings, and the server keeps the last one
listed, so MCP/Obsidian input can't break it. Groups are headings in the picker; pills read `Type › Bug`. Names share the
team's namespace. A copy of another team's grouped label lands in the team's group of the same name (`ownCopy`). Moving a
label into a group is refused while an issue holds a sibling; deleting a group ungroups its labels. Managed on
`/settings/labels?team=KEY` (`routes/LabelSettingsPage.tsx`, the "Issue labels" table: one team at a time; name,
description, issues, last applied, created, sortable; new label/group, rename, color, move, delete), linked from Settings,
team settings and the palette. "Last applied" is `issue_labels.applied_at` (null for rows older than the column), so
`setIssueLabels` writes only the difference — never delete-and-reinsert an issue's labels. List rows are a
`div` with two `<Link>`s and the pickers between them, because a picker is a
button and can't nest inside a link. Radix Popover content has `role="dialog"`, so don't select the create dialog by
that role. Week-board cards have status/priority pickers too: the card's title `Link` is stretched over the card
(`after:inset-0`) with the pickers above it, and `CardControl` stops `mousedown`/`touchstart` so a press on a picker (or
in its popover, whose events bubble through the portal) never reaches the card's drag sensors.

**Keyboard navigation** (`lib/useListNavigation.ts`, used by `IssueListPage` and the week board): one row is _selected_ — `j`/`↓`,
`k`/`↑` move it, `Enter`/`o` open it, `s` / `p` / `l` open its status / priority / labels picker (`l` only in
lists: on a board it moves right; a list row's label pills are the labels picker's trigger), `Esc` clears it. The pointer moves the
same selection (hover = select), so there is one highlight; rows carry `data-row-id` / `data-selected` via `rowProps`,
and pickers are controlled via `pickerProps` (`Picker`'s optional `open`). Invariants:

- **Shortcuts are suspended** while a text field has focus _or_ any `[role="dialog"][data-state="open"]` exists (popovers
  are dialogs too): `shortcutsSuspended()` in `lib/shortcuts.ts`, used by both `useShortcut` and this hook. The dialog
  check matters: Radix traps focus in a dialog, so a bare key can land on a dialog button while whatever is behind it is
  still listening. Any new bare-key shortcut must go through it.
- **Going Back restores the selection and scroll offset**, keyed by history entry (`location.key`, in a module-level
  map): a fresh navigation to the same list is a new entry and starts clean (a fresh visit also resets the scroll
  container to the top). The saved state is read once on mount, and `/` and `/team/:teamKey` render the same
  component, so **the list component must be keyed by `location.key`** (`IssueListPage` wraps `IssueList` for this);
  otherwise React reuses one instance across them and carries the selection over. The scroll offset is tracked on `scroll`
  (reading it on unmount is too late: the page is gone and the browser has clamped it) and only while rows exist. Layout's
  `<main data-scroll-container>` is what the hook scrolls. The pointer position is tracked globally so the synthetic
  mousemove after a route change (same coordinates) can't overwrite a restored selection.
- **Focus goes stale.** Radix returns focus to a picker's trigger when it closes, so after `p`, Esc, `j` the focus ring
  would sit on the previous row and Enter would activate that row's button. Moving the selection blurs row controls, and
  Enter defers to a focused control only if it is in the selected row or outside the list.
- **Follow the selection only briefly after a keyboard action** (`followUntil`, 3s): a hover-selected row is already
  under the pointer, and a refetch that reorders rows minutes later must not yank a list the user has scrolled away
  from. A wheel/touch scroll or a real mouse move ends the window early. Rows use `scroll-mt-*` to clear the sticky
  header (40px); a group's first row also clears the group header (32px).
- **Tell a real pointer move from a scroll-induced one by coordinates**, not `movementX` (browsers fire a mousemove at
  unchanged coordinates when content scrolls under a still pointer).
- **Shortcuts are planned ahead** (`docs/shortcuts.md` lists the whole sheet, marked Bound / Later / Skip — when a
  feature lands, give it the key from there). Every binding is an entry in `SHORTCUTS` (`lib/shortcuts.ts`), written
  `mod+shift+m` (chord) or `g i` (sequence: "G then I"), and bound with `useShortcut(SHORTCUTS.x, handler, opts)`
  (`lib/useShortcut.ts`): one capture-phase `window` listener, newest binding wins, a match is consumed
  (`stopPropagation`), so it runs before `useListNavigation`'s own listener. Letters and modified punctuation match the
  physical key too (⌥F types "ƒ" on a Mac, ⇧, types "<"); bare punctuation matches the character only (`?` vs `/`).
  Bare/⇧ keys are suspended like the list's; modifier chords also skip text fields and open overlays unless
  `inFields` / `overDialogs`. A sequence's first key isn't consumed (a list's `o`/`p` still work); if something else
  prevents it, the sequence is off. Issue-wide actions (copy, ⌥F, ⌘⌫, ⌘⇧D) are `useIssueShortcuts(issue)`, called by the
  issue page and with the selected row by the lists/boards. "O then …" opens the palette on a page (`PalettePage`).
- **The `?` / ⌘/ sheet** (`ShortcutsDialog`, the right-hand panel with a search field) renders `SHORTCUT_GROUPS`.
  A few keys are bound outside `useShortcut` and only listed (`useListNavigation`, the toast's ⌘⌥O, ⌘Enter in forms, the
  CodeMirror keymap): change the list with them. Render a binding with `ShortcutKeys` / `BindingKeys`, not hand-made
  `Kbd`s. ⌘K is disabled while the create dialog or the sheet is open, and left to the editor (link) over selected text.
- **Board mode:** pass `columns` (ids per column, in display order) instead of `ids`: `j`/`k` stay in a column, `h`/`l`
  (and `←`/`→`) move to the nearest non-empty column. `WeekBoardPage` is keyed like `IssueListPage` for the same reason.
- Render keys with the shadcn `Kbd` / `KbdGroup`, not a hand-styled `<kbd>`.

**Markdown formatting** (`lib/markdown/formatting.ts`, `components/MarkdownToolbar.tsx`): descriptions and comments are
CodeMirror (`ui/markdown-editor.tsx`). The toolbar's and the keymap's commands are the same `(state) => TransactionSpec`
functions (tested against a bare `EditorState`); they only insert/remove markdown characters. A list item nests at its
parent's content column (3 spaces under `1. `), or CommonMark won't nest it. The toolbar is phone-only and opt-in per editor:
`toolbar="floating"` = the app-wide bar above the keyboard (`FloatingMarkdownToolbar` in `Layout`); `toolbar="inline"` = the
page renders `MarkdownToolbar` itself — required inside a dialog (the create sheet), where a tap outside the dialog closes it.
Its buttons cancel `mousedown` so a tap never blurs the editor (the keyboard stays up and the uncontrolled `onBlur` save
doesn't fire mid-edit).

**Right-click menu** (`components/IssueContextMenu.tsx`, on `ui/context-menu.tsx`): the issue context menu on list
rows (`IssueRow`, the project page's rows), week-board cards and month chips — status, priority, due date, labels, project,
move to team, remind me, copy, open in new tab, delete (Undo toast). Wrap a row in `<IssueContextMenu issue>`; the row must
forward props/ref (`ContextMenuTrigger asChild`). Its items and queries mount only while it is open, so its mutations keep
their follow-ups in the mutation options (`mutate()` callbacks don't run once the menu has unmounted). Off on phones.
Open menus (`[role="menu"]`) suspend bare-key shortcuts like dialogs do.

React synthetic events bubble through portals: a popover inside a `<form>` sends its key presses to the form's
`onKeyDown`. Handlers there must check `e.currentTarget.contains(e.target)` (see `CreateIssueDialog`'s Cmd+Enter).

Testing note: in the in-app browser, press Enter with the key name `Enter` (not `Return`). A backgrounded pane freezes
CSS transitions and animations (`document.hidden`): closed popovers stay mounted and computed colors lag a step. And editing a hook's shape
(adding a `useRef`) while the page is open crashes Fast Refresh with "Rendered more hooks" — reload before judging. dnd-kit keyboard drags:
the pane's key events have an empty `code`, so dispatch real `KeyboardEvent`s; and in a hidden pane a move that makes the
sensor scroll (ArrowDown below the fold) never happens, because its smooth scroll is frozen — use a viewport tall enough not
to scroll.

### Week board (`apps/web/src/routes/WeekBoardPage.tsx`)

Board at `/week` and `/team/:key/week`: one column per day, drag a card to reschedule or reorder. A
"day" is just `issues.dueDate`. A drop calls `issue.place({ dueDate, ids })` (`placeIssues()` in the service layer):
"these issues, in this order, are that day's column" — it numbers the whole destination column `sortOrder` 1..n in one
transaction and writes only rows that changed. `sortOrder` 0 means never placed and sorts _after_ placed cards (then
priority, then issue number), so new tasks land at the bottom; `updateIssue` resets it to 0 when `dueDate` changes.
The web side does an optimistic cache update + rollback. Columns: Unscheduled (open issues with no date, drop = clear
date), Overdue (open, date in the past; display-only, not a drop target), then 7 days starting today. Completed
issues stay on their day but aren't draggable; canceled ones are hidden. The "+" in a column header opens
`CreateIssueDialog` with `defaultDueDate`. Dates are local-calendar strings — use `lib/dates.ts`, never
`toISOString()` (UTC shifts evening tasks to tomorrow).

Drag-and-drop is `@dnd-kit/core`: `MouseSensor` (6px to start, so a click still opens the issue) and `TouchSensor`
(250ms press-and-hold, so swiping still scrolls the board). No keyboard sensor yet. The drop position is computed from
the dragged card's center vs. the column's `[data-card-id]` rects (`insertIndex`), not from dnd-kit's sortable.

### Checklist (`services/checklist.ts`, `routes/ChecklistPage.tsx`)

`/checklist`: quick checkbox items (`checklist_items`), deliberately **not issues** — no team, status, history, inbox or
trash; removing one is permanent. MCP: `list_checklist`, `add_checklist_item`, `set_checklist_item_done`,
`update_checklist_item` (text) and `delete_checklist_item` (another app syncs its checklist with these, so keep
their names and shapes).

### Upcoming (`routes/UpcomingPage.tsx`)

Sidebar "Upcoming" (calendar icon; a bottom-bar tab on phones): issues by due date in three URL-routed views —
List (`/upcoming`: open issues with a date, Overdue first, then one group per day, rows show only the time), Week
(`/upcoming/week`: the week board itself, `WeekBoardPage upcoming`, which only swaps the header) and Month
(`/upcoming/month`: a 6×7 grid from `monthGrid()` in `lib/dates.ts`, Sunday first). All three read the same
`issue.list({ limit: 500 })` cache, so they share the week board's window. Day ordering (`isOpen`, `byManualOrder`,
`byDueDate`) is `lib/issueOrder.ts` and the optimistic drop is `lib/usePlaceIssues.ts`, both shared with the week board.
Month: drag a chip to another day = `issue.place` appending it to that day; canceled hidden, finished struck through and
not draggable; keyboard nav treats each day as a column. On phones the cells show dots and the tapped day lists below.
Not team-scoped yet. The issue row is `components/IssueRow.tsx` (shared with `IssueListPage`).

### Inbox (`services/inbox.ts`, `routes/InboxPage.tsx`)

Inbox at `/inbox`, one per person: one row per issue they are **subscribed** to that something else (a colleague,
Claude over MCP, a webhook or connector) created, changed or commented on, newest event first. It is **derived** from
`issue_history` + `comments`; its tables are `inbox_state` (per issue and person, `read_at` / `archived_at`) and `issue_subscriptions`. Activity after `read_at` is
unread; archiving hides activity up to `archived_at`, so the next event brings the issue back.

- **Subscribing** (`services/subscriptions.ts`): creating, being assigned and commenting subscribe (`ON CONFLICT DO NOTHING`, so an
  explicit unsubscribe holds); an issue nobody made subscribes the workspace's owner. Subscribe / Unsubscribe is on the issue page
  (⇧S). Only activity from `since` on counts (null = from the start), so being assigned an old issue doesn't bring its past along.
  Write comments with `insertComment`, never a bare insert.
- **What counts** (`services/sources.ts`): `DIRECT_SOURCES` (`user`, `obsidian`, `agent-chat`) are news when someone _else_ did it, except
  their edits to a title, description or labels (`QUIET_FIELDS`), which would flood it on every autosave. What Claude does for
  you over MCP is news to you. `recurring` and `triage-rule` never are.

Opening a row marks it read; `E` archives (with an Undo toast), `U` toggles read. On desktop it is a split view:
`/inbox/:ref` shows the issue (`IssueDetailPage`, whose grid is a container query so its properties stack in a narrow
pane) beside the list, which scrolls in its own pane (`useListNavigation`'s `scrollRef`). With a preview open, `j`/`k`
move it too (`onKeySelect`); archiving the previewed issue opens its neighbor; Esc closes it; moves replace the history
entry. The list is keyed by the tab id, not `location.key`, so opening rows doesn't remount it. Phones redirect
`/inbox/:ref` to `/issue/:ref`. The web polls (`useInboxUnreadCount`, 60s) because
inbox events come from other processes and there is no push channel to the browser yet.

### Triage (`services/triage.ts`, `routes/TriagePage.tsx`, web `components/Triage.tsx`)

Triage, plus a **workspace triage** above the teams'. A team has triage on **exactly when it has a status of type
`triage`** (first in `STATE_TYPES`; the one type a team may lack — `deleteState` exempts it, a second is refused); the
toggle is team settings (`enableTriage` / `disableTriage`, which moves waiting issues through the history).

- **Entry rule** (`initialState` in `createIssueTx`): no status given + the team has triage + (a non-own source, or
  `input.triage` — the web sets it from a Triage page) → Triage. `OWN_SOURCES` lives in `services/sources.ts`, shared with
  the inbox, so the two can't disagree. Re-syncs never move an issue in or out.
- **Excluded by default**: `listIssues` drops triage-type issues unless `stateType: 'triage'`, `status` or `includeTriage`
  — which covers the web lists/boards/palette, MCP `list_issues` and connectors (Obsidian writes no note until an issue
  leaves triage; its `onChange` also skips them). The calendar feed excludes the type too.
- **Workspace triage = the intake team** (`teams.kind = 'intake'`, at most one, statuses Triage + Canceled, fixed). Issues
  created without a team land there while it is on (`resolveTeam` with no ref → `activeIntakeTeam`, else the oldest
  `kind = 'team'`). Off = its Triage status is deleted (refused while issues wait); **the row stays** so declined issues keep
  their identifiers and the key/counter carry over. It is hidden from `listTeams`, never nested (`checkNesting`), never a
  move target (`moveToTeam` refuses it), and its statuses can't be edited. Route = `updateIssueTx({ teamId, stateId })`,
  i.e. a team move (new number, old identifier resolves).
- **Snooze** is two columns evaluated at read time (`stillSnoozed`): hidden while `until > now()` and no history/comment row
  is newer than `snoozed_at`. Snoozing writes no history row (it would wake itself); leaving triage clears both columns.
- Web: one app-wide `TriageDialogHost` (accept/decline/route/snooze; duplicate is the relation dialog), `TriageBanner` on
  the issue page (keys only on its own page), `/triage` and `/team/:key/triage` (Inbox-style split view; the keys act on the
  selection, and an action advances it). **Don't call `useTabTitle` in a split-view list** whose preview (`IssueDetailPage`)
  sets the tab title too — the two ping-pong into "Maximum update depth exceeded"; titles come from `defaultTitle` in
  `lib/tabs.tsx`. Sidebar counts poll `triage.counts` (60s). MCP: `list_triage`, `accept_issue`, `decline_issue`,
  `route_issue`, `snooze_issue`, `unsnooze_issue`, `get_triage_status`, `set_team_triage`, `set_workspace_triage`
  (the agent chat creates into triage only with `create_issue({ triage: true })`: it's an own source). Behavior specs: the OpenSpec capabilities `triage` and `workspace-triage`.
- **Triage rules** (`services/triage-rules.ts`, pure `triage-rules-match.ts`, web `components/TriageRules.tsx`): an ordered
  `triage_rules` list per queue (`team_id`; the workspace's hang off the intake team's row, so they survive off/on), edited
  only while that queue is on. They run when an issue **enters** a triage status: `createIssueTx` (created in triage) and
  `updateIssueTx` (a status picked, a move/route into triage) call `runTriageRules` inside their transaction, so no queue
  shows an issue before its rules ran; edits to an issue already in triage and connector re-syncs never run them. Facts:
  `source` = the `created` history row's (who created it, not who moved it), text, labels, priority. `plan()` is
  first-wins for priority/assignee/project/status (a later different value is a `last_conflict` on that rule), unions
  labels, and a route ends the list. Writes go through `updateIssueTx` with source `triage-rule` (an own source: no
  inbox; the timeline says "Triage rule") and the optional internal `run` argument, whose `visited` set makes a route
  into another team's triage run that team's rules once and stops cycles. Actions store ids (labels by name, resolved in
  the issue's team); a gone target is skipped as a conflict. MCP: `list_triage_rules`, `create_triage_rule`,
  `update_triage_rule`, `reorder_triage_rules` (names in, never creates an agent; no delete, web only). Behavior spec: the
  OpenSpec capability `triage-rules`.
- **Triage suggestions** (`services/triage-suggestions.ts`, pure `triage-suggestions-core.ts`, web `TriageSuggestions` in
  `components/Triage.tsx`): a language model suggests the team (unrouted only), ≤3 labels and ≤3 likely duplicates for an
  issue in triage, as one-click chips on the triage banner — never applied without a click. The model is the **agent's**
  (`suggestionConfig`/`suggestionModel` in `lib/agent-model.ts`, tool-less), so it works locally and hosted;
  `TRIAGE_SUGGESTIONS=off` turns it off. Computed the first time the banner (issue page / Triage preview, never the
  list) asks, **outside any transaction** (a local model took ~78s; 120s timeout), cached in `triage_suggestions` per
  `input_hash` (title + description + team — not labels, so applying one doesn't recompute); a failure is cached too and
  the banner offers a retry (`refresh`). An in-process map shares one call between concurrent requests. Output goes
  through `normalizeSuggestions`: only real teams, offered labels and candidate issues survive, in their real spelling —
  a model's invention never reaches the database. Duplicate candidates are Postgres full-text search (`issues_fts_idx`,
  `to_tsvector('simple', …)`, hand-written in migration 0030) over open, live issues. Read-time filtering drops applied
  labels, a team suggestion once routed, closed duplicates, and a dismissal (`dismissed_hash`). An unrouted issue's
  label chip moves it to the suggested team with the label (`issue.update({ teamKey, labels })`), so labels are never
  created in the intake team; no team suggestion, no label suggestions. MCP: `get_triage_suggestions` (read-only).
  Behavior spec: the OpenSpec capability `triage-suggestions`.

### Reminders (`services/reminders.ts`, web `components/Reminders.tsx`, `lib/reminders.ts`)

Personal: each person has their own, whether or not they follow the issue.
"Remind me": `issue_reminders` rows; at `remind_at` the issue shows up in the inbox ("You asked to be reminded
about this issue"). **Nothing fires at that moment** — `listInbox()` unions in rows whose `remind_at <= now()` (one's
own, set by hand or by Claude: reminders bypass `OWN_SOURCES`), so there is no scheduler and a reminder that came due while the server was
down still appears. An issue has at most one _pending_ reminder per person (`setReminder` replaces it, `clearReminder` deletes only
pending ones); past rows are kept because they _are_ the inbox events. `getIssue` returns the pending one as `reminder`.
Web: the desktop header has the chip ("21 hours from now"; its menu reschedules/cancels) and a "…" menu; ⇧H opens the
quick-pick popover (presets + a typed-time field parsed by `parseReminder`, pure and tested) and "Custom…" opens a
two-month calendar dialog. A menu item that opens the popover/dialog does it from the menu's `onCloseAutoFocus` (the
menu's focus return would otherwise dismiss it). Phone: "…" → `ReminderPhoneModal`, plus a chip in the properties
panel. Setting one toasts "Reminder set" with the time. MCP: `set_reminder` / `clear_reminder`. Behavior spec: the OpenSpec capability `issue-reminders`.

### Links / Resources (`services/issue-resources.ts`, `services/link-preview.ts`, web `components/IssueResources.tsx`)

"Add link…": `issue_resources` rows (url, title, description, icon), listed under **Resources** on the issue page
and returned by `getIssue` as `resources`. Not `external_links` (`links`), which is where a connector's issue came from.
Opened from the "…" menu, **Ctrl+L** (Ctrl on every platform: ⌘L is the browser's address bar) or the
section's "+". Adding reads the page first (`fetchPreview`: 4s timeout, only the `<head>`, `og:*` then `<title>`/meta
description, the largest `<link rel=icon>` else `/favicon.ico`; `parsePreview` is pure and tested) — outside the
transaction, and a page that can't be read still links with no preview. **SSRF guard:** links can come from Claude
(whose input may be an email or webhook), so the preview never reads a non-public address (loopback, private,
link-local, CGNAT/Tailscale, …): checked by a custom DNS `lookup` on the socket (so rebinding can't slip past), on IP
literals directly (Node skips `lookup` for them), and on every redirect (followed by hand). Such a link is saved with no
preview; `LINK_PREVIEW_ALLOW_PRIVATE=1` lifts it for a local server. `normalizeUrl` completes a bare address
(`host:8080/x` is a port, not a scheme; a dotless host needs a typed scheme: `http://macbook:4100`) and admits only
http(s), `obsidian:` and `mailto:`, so a stored link is safe in an `href`. Unique per `(issue, url)`: adding the same URL returns the existing link. Adding/removing is a
`link` history row (`recordLink`, `{ url, title, iconUrl }` ↔ null); removing one you just added erases it, like a
restore. Renames aren't recorded. MCP: `add_link` / `remove_link`. Behavior spec: the OpenSpec capability `issue-links`.

### Images (`services/images.ts`, `routes/files.ts`, web `lib/imageUpload.ts`, `lib/markdown/images.ts`, `imageUpload.ts`, `components/IssueImage.tsx`)

Pasted, dropped or picked images in issue descriptions and comments. The bytes are in Postgres (`issue_images`); the text holds
`![alt](/files/<id>)`, and nothing else records which issue an image is for.

- **An image belongs to a workspace, and only its people open it.** `GET /files/:id` can't use `X-Workspace` (an `<img>` sends no
  headers), so `openImage` checks the account against the image's own workspace; someone else's is the same 404 as a missing one.
- **Types come from the bytes** (`sniffImage`: PNG, JPEG, WebP, GIF). Never SVG: it can hold scripts. 10 MB at most; the web shrinks
  first (`uploadSize`: 2000px, but a long screenshot stays readable), one file at a time (a phone runs out of memory), and always
  re-encodes JPEGs, which drops where a photo was taken. Animated files go as they are: a canvas keeps one frame.
- **The text pasted over goes only once the image is in** (`Pending.replaces`). `lib/fileDrops.ts` stops a file dropped beside an editor from
  opening in place of the app.
- **Only `/files/<uuid>` is drawn as an image** (`isImagePath`). Any other address stays text, so pasted Markdown can't load remote images.
- **An upload in progress is a decoration, never text**: text would be saved on blur or sent. Senders wait for it (`onUploading`),
  and an insertion without focus saves itself (`imagesAdded`, like `taskToggled`).
- Uploading is opt-in per editor (`images`); every editor draws references. Text shown outside one goes through `CommentBody` /
  `splitImages`, a one-line preview through `nameImages`.
- **Unused images are deleted** by the hourly trash job (`deleteUnusedImagesEverywhere`) a day after the last text let go of them. It scans
  `IMAGE_TEXTS`: a new Markdown column must be added there, or its images disappear (`images.test.ts` checks `description` / `body` columns).
- **MCP:** a tool names the images in its result (`ToolDef.images`) and `mcp-tools.ts` attaches them after the JSON: `get_issue` the
  first five, `get_image` one from any text, never more than Claude takes (1 MB an answer, 8000px a side). Only the connection's workspace's (`viewImages`); the in-app agent gets text alone. `add_image`
  takes base64 or a public URL (`fetchPublicFile`, the link previews' SSRF guard) and returns Markdown, or appends it to issue `ref`;
  it refuses a damaged file and strips a JPEG's metadata (`image-file.ts`).
- **Obsidian** notes show them as embeds: see the connector's invariants. Plan: the OpenSpec change `issue-images`.

### Working in one workspace at the same time

- **Saved text fields** (`lib/sharedText.ts`, `ui/markdown-editor.tsx`, `SavedInput` in `InlineField.tsx`): a field holds what the edit
  started from. Untouched, it follows the saved text; **never compare a blur's value with the latest saved text**: a page merely open would
  put a colleague's change back (it did). A description is saved with `defaultValue` + `onSave(value, base)`, which sends `descriptionBase`;
  the server refuses it with CONFLICT if the text changed since (`services/description-base.ts`) and the editor's toast asks which to keep.
  Titles and names use `SavedInput`: the last real edit wins. MCP and connectors send no base.
- **Lists refresh every 30s** while on screen (`lib/liveQueries.ts`): add a query there if others can change what it shows.
- **Mentions** (`@task-app/shared/mentions`): links, `[TSK-1](/issue/TSK-1)` and `[@Sam](/person/<assignee id>)`. People are offered only in
  issue comments (`mentionPeople`), because only there does a mention reach anyone: `insertComment` subscribes them, also after an
  unsubscribe. Posted comments draw them with `CommentBody`, one-line previews with `nameMentions`.
- **Times that are compared come from the server's clock** (`new Date()`), never one from it and one from SQL's `now()`: the two differ.
- **A crash** shows `ErrorBoundary` (around the page, and at the root) and is logged by the server as `Browser crash:` (`routes/client-errors.ts`).

### Relations (`services/relations.ts`, `relations-group.ts`, web `components/IssueRelations.tsx`)

"Mark as": blocked by / blocking / related / duplicate of, in `issue_relations`. **One row per relationship,
in a canonical direction** (the pure, tested `relations-group.ts`): "A blocked by B" is B's `blocks` row, `related`
is stored in uuid order, `duplicate` from the duplicate. A pair has at most one row: `addRelation` takes an advisory
lock on the pair and replaces whatever was there. Input `kind` reads from `ref`'s side (`blockedBy | blocking | related
| duplicateOf`); `getIssue().relations` groups from the issue's side, plus `duplicates`, hiding trashed issues (the rows
stay, so a restore brings them back; a purge cascades). Each add/removal writes a `relation` history row on **both**
issues (`recordRelation`, snapshot `{ kind, issueId, identifier, title }` from that issue's side); removing a relation
the same source just added erases the add if it is still that issue's newest row. Marking an open issue a duplicate
moves it to its team's first canceled status through `updateIssueTx` (`updateIssue`'s body, for a caller's
transaction). Web: one app-wide dialog (`RelationDialogHost` in `Layout`, opened by `openRelationDialog`) so the "…"
menu (desktop and phone), the right-click menu and `M then B/X/R/M` (in `useIssueShortcuts`, so selected rows too) all
share it; menus open it from `onCloseAutoFocus`. tRPC `issue.addRelation` / `removeRelation`; MCP `add_relation` /
`remove_relation`. List rows (`IssueRow` → `RowBlocks`) show blocked / blocking chips (count + hover card) from
`issue.list`'s `blockedBy`/`blocking` — tRPC only (`listIssuesWithBlocks`; `listIssues` stays lean for MCP and
connectors). `openBlocks()` counts a relation only while both issues are open and untrashed (the pure
pairing is `pairBlocks`, unit-tested); desktop only. Obsidian ignores relations. Behavior spec: the OpenSpec capability `issue-relations`.

### Assignees (`services/assignees.ts`, web `components/AssigneeIcon.tsx`, `AssigneePicker` in `IssuePickers.tsx`)

Assignee. `assignees` holds one `person` row per account (`user_id`; the name set in Settings → Profile) plus
`agent` rows (Claude, a local model, …), unique on `lower(name)` across both. Credentials are in `users`, never here. `issues.assigneeId` (and `recurring_issues.assigneeId`, copied onto each spawned issue) is a nullable FK,
`SET NULL`. The API/MCP speak **names**: `"me"` is the person acting (refused for a webhook or automation); an unknown name is an agent, **created
on first use** (`resolveAssignee`); the web sends the assignee's **id** (a cached name may be stale), which never creates one; a deactivated person is refused (but can be filtered by), and automations skip them (`assignableId`; automations assign by id, since an owner on their own is called "Me"); `null`, `""`, `none`/`unassigned`/`nobody`/`null` unassign and are not valid agent
names; `list_issues({ assignee })` filters (`"none"` = unassigned) and never creates. History field `assignee` (`{ name, kind }`)
is diffed like any other, so every write path is covered. Deleting an agent goes through the history (`deleteAgent`) so
timelines and connectors hear it — never delete the row directly.

- **Pictures** (`assignees.image`, a ≤60k `data:image/` URL the web resizes to 64px; one's own in Settings → Profile, agents' in Settings → Agents) are **kept out of
  issue payloads** (`columns: { image: false }` in `issues.ts`/`history.ts`/`recurring-issues.ts`): every list row would carry
  a copy. `AssigneeIcon` reads them from the cached `assignee.list` by `id`; an agent named "Claude" without a picture gets
  `public/agents/claude.svg` (Anthropic's press-kit icon, unaltered). Always pass `id` to `AssigneeIcon`. `assignee.list` puts the caller first (`isMe`).
- Web: `AssigneePicker` (`variant` field/chip/icon; `onChange(id, picked)`) is on the issue page (`A`), phone page, create
  dialog/sheet, list rows, week-board cards, Next actions rows and the right-click menu. Rows keep their own mutation for it
  (like labels) rather than widening each page's `Patch`. `useListOnOpen` is the shared lazy fetch for pickers.
- Behavior spec: the OpenSpec capability `assignees`.

### Trash (`issues.deletedAt`, `routes/TrashPage.tsx`, `components/TrashedBanner.tsx`)

Deleting an issue is a soft delete: `deleteIssue()` sets `deletedAt`, records a `deleted` history row and sends the
`deleted` event (so the Obsidian note moves to the vault's `.trash`, as before). `restoreIssue()` clears it and sends an
`upsert`, which re-creates the note. Comments, history, labels and links are kept throughout. `resolveIssueId()` treats a
trashed issue as not found ("is in the trash") unless `includeDeleted`, which covers update, comment, parent refs and
MCP; **any new query on `issues` must add `isNull(issues.deletedAt)`** (lists, inbox, calendar, progress counts all do).
Only tRPC `issue.get` passes `includeDeleted`, so the issue page opens with a banner (Restore / Delete for good) over an
`inert` body. Deleting from the page needs no confirmation (it stays on the page; Restore is the undo); a restore within
5 minutes of one's own delete erases both history rows. Permanent deletion (`purgeIssue`) only works from the trash and
is web-only; MCP has no delete at all. `services/trash-runtime.ts` purges issues trashed over `TRASH_RETENTION_DAYS`
(30) at boot and hourly. A connector re-sync (`upsertFromExternal`) leaves a trashed issue alone. `/trash` is reached
from the palette ("Trash") and Settings.

**Projects have a trash too** (`projects.deletedAt`, `services/projects.ts`, web `components/ProjectTrash.tsx`). Unlike an
issue, a trashed project **detaches** what points at it: `deleteProject()` takes its issues (trashed ones too) and recurring
templates out of it through the history (so each issue's timeline and connectors hear it), and remembers them with their
milestones in `projects.trashed_links`; `restoreProject()` puts back each one that hasn't been given another project
meanwhile. Detaching is what keeps every issue query (lists, progress, next actions, Obsidian) correct without a filter;
an undo within the 5-minute burst window leaves no history. Milestones, comments, updates, favorites and initiative links
stay on the row, hidden with it. **Any new query on `projects` must add `liveProject`** (`services/live-projects.ts`), and
anything that attaches to a project checks `assertLiveProject` (issue/recurring create and update via `projectFor()`,
milestones, comments, updates, initiative links). Only tRPC `project.get` passes `includeDeleted`, so the page shows a
banner (Restore / Delete for good) instead of its tabs. Deleting asks first (`ConfirmDialog`) and toasts with Undo; the
trash runtime purges projects too. MCP has no project delete.

### Project activity (`services/project-activity.ts`, `components/ProjectActivity.tsx`)

The project page is three URL-routed tabs — Overview (`/project/:id`: description + milestones), Activity
(`/activity`), Issues (`/issues`) — as child routes of `ProjectDetailPage` (the layout: title, tab strip, properties
sidebar, `<Outlet context>` carrying `{ project, phone, refresh, patch }`). The strip is Radix `Tabs` driven by the path,
each trigger a `NavLink asChild`, like `ViewSwitch`. The Activity tab is a composer (Comment / Update) above a
newest-first feed grouped by month (the current month has no heading).

`project_comments` and `project_updates` are separate tables merged at read time (`mergeFeed`, 200 newest; pure and
unit-tested in `project-activity-feed.ts`). An update has a health (`project_health` enum) and a **progress snapshot**:
% of the project's non-canceled issues that are completed, sampled when it is posted (same definition as a milestone's).
The previous update's progress and time are **copied onto the new row**, not joined at read time, so the "47% → 62%"
delta survives deleting the earlier update. `projectActivity.composer` returns what the composer previews (current
progress + last update) so web and MCP agree with what posting records; "Due today / in 3 days / 2 days overdue" is
`dueState()` in `lib/dates.ts` (hidden for completed/canceled projects); the composer query has `staleTime: 0`. `source` is `user` or `mcp`, like issue comments. MCP: `list_project_activity`,
`add_project_comment`, `post_project_update` (delete is web-only, for its author or an admin). Not in the Inbox, no editing, no replies.
The snapshot/cascade behavior has a Postgres integration test (`project-activity.db.test.ts`) that is skipped unless
`TEST_DATABASE_URL` points at a scratch database whose name contains `test`/`scratch` (never the real one). The project
page's Overview description is keyed by its saved value (uncontrolled field that remounts per tab), and the layout
prefetches the tab's issues/milestones so they don't wait on `project.get`.
Behavior spec: the OpenSpec capability `project-activity`.

### Initiatives (`services/initiatives.ts`, `routes/InitiativeListPage.tsx`, `routes/InitiativeDetailPage.tsx`)

Initiatives: a goal above projects, at `/initiatives` and `/initiative/:id`. Projects link **many-to-many**
through `initiative_projects` (both FKs cascade, so deleting either side only drops the link; adding twice is
`ON CONFLICT DO NOTHING`). Status is its own enum (`initiative_status`: proposed/planned/active/completed/canceled —
not `project_status`), priority is issues' 0–4, the owning team is optional (`SET NULL`; the list filter takes the
team's subtree). **Labels are a separate app-wide set** (`initiative_labels`, unique on `lower(name)`, created on first
use by name), never the team-scoped issue `labels`. Progress is never stored: two grouped queries (per initiative for
the list, per project for the detail) with the project/milestone definition (completed ÷ non-canceled, non-trashed
issues, `progressPercent()`). The project page lists a project's initiatives via `initiative.list({ projectId })`
(`components/ProjectInitiatives.tsx`); project mutations invalidate `initiative.*` since those embed project names.
Status icons reuse issue state shapes (`InitiativeStatusIcon`). MCP has no delete tool (web-only, behind a `ConfirmDialog`; permanent — initiatives have no trash).
Behavior spec: the OpenSpec capability `initiatives`.

### Next actions (`services/projects.ts`, `services/next-actions-order.ts`, `routes/NextActionsPage.tsx`)

GTD-style view at `/projects/next` (Projects' List / Next actions switch): each `started` project with its `goal`
(`projects.goal`, one line, ≤200 chars, `''` → null; also under the title on the project page, `ProjectGoal`) and its
next action. **Nothing is stored**: `listNextActions()` loads the open issues of started projects and picks one per
project with the pure `nextActionOrder` comparator (unit-tested; the only definition of the order), so completing one
promotes the next on the refetch. Backlog never counts — that's how to park a task. Each next action carries
`doneStateId` (its own team's first completed state; projects span teams), which the done button sends through the
plain `issue.update`; Undo waits for that request before restoring. Quick-add is `project.quickAdd` →
`addProjectIssue()`, not `issue.create`: that would land in Backlog, invisible here, so it picks an unstarted state of
the team of the project's newest issue. MCP: `list_next_actions`. Behavior spec: the OpenSpec capability `next-actions`.

### Fuzzy dates (`packages/shared/src/fuzzy-date.ts`, `services/fuzzy-columns.ts`, web `components/FuzzyDatePicker.tsx`)

Start/target dates. A fuzzy date is a period at `day | month | quarter | half | year`, written as one token:
`2026-10-15`, `2026-11`, `2026-Q4`, `2026-H2`, `2026`. The API, MCP, Obsidian and history speak tokens; the tables store
an **anchor date + a `date_resolution`** — a start on its period's first day, a target on its last — so SQL sorts and
compares plain dates (`ORDER BY target_date`, overdue = last day < today). `fuzzy-columns.ts` converts at the service
boundary: `startColumns`/`targetColumns` on write, `presentDates` on every read (nested `project` rows too). **Any new
read of these columns must go through `presentDates`/`tokenOf`**, or the client gets `2026-12-31` instead of `2026-Q4`.
The pure module lives in its own workspace package, `@task-app/shared` (server, web and connectors all need it; the
connectors package can't import the server), and is unit-tested there.

- Projects and initiatives: `startDate` + `targetDate`, any resolution, start ≤ target (checked on the merged row, so a
  one-sided patch can't invert it). Milestones stay day-only.
- Issues: a `targetDate` of month/quarter/half/year only — **never a day; that is `dueDate`**, which is untouched and still
  the only thing that places an issue on the week board, month grid and calendar feed. The two are independent. No start
  date on issues. History field `target` (token snapshots); Obsidian `target:` frontmatter (an unreadable value is left in
  the note untouched); Upcoming's List groups target-only issues by period after the dated days (`upcomingGroups`).
- Next actions: an _unstarted_ issue whose target period hasn't begun is **parked** (`isParked`), not eligible; rows
  report `parked`. That is the way to defer a task to "next quarter".
- Web: one `FuzzyDatePicker` (tabs per allowed resolution; popover on desktop, `PhoneModal` on phones); `FuzzyDateField`
  (desktop property), `FuzzyDateChip`, and `DateRangeChip` (phone: one chip reading `Jun 29 → H2 2026`, its menu opens
  the start or target picker from `onCloseAutoFocus`). Labels: `formatFuzzy` / `formatRange`; due copy: `targetState`.
  Sort targets with `compareTargets`, never by the token string.

Behavior specs: the OpenSpec capabilities `fuzzy-dates` and `issue-target-dates` (plus `projects`, `initiatives`,
`next-actions`).

### Teams page (`routes/TeamListPage.tsx`, `components/CreateTeamDialog.tsx`)

`/teams` lists every team and creates new ones (so do the sidebar's "Teams" heading + "+", and the palette's
"New team"). The dialog suggests the key from the name (initials, else the first three letters) until the key is
edited. `createTeam()` rejects a key already in use with a `BadRequestError`, not a unique-violation 500. On phones
the page has a big title, round compose button, tall rows.

**Team settings** (`routes/TeamSettingsPage.tsx`, `/team/:key/settings`; the gear on each `/teams` row and "Team settings"
in the sidebar team menu): name + icon, identifier, parent team, and issue statuses. Each field saves on its own through
`team.update` (the name on blur/Enter, Esc reverts). **Changing the identifier** (`changeKey` in `services/teams.ts`, after a
confirmation) renames every issue (TSK-12 → ENG-12) and writes each one a `team` history row, the same row a team move
writes, so old identifiers keep resolving; the timeline shows it as "changed the identifier" when both sides carry the same
team name (the key changes before a rename in the same update, for that reason). Open tabs on `/team/OLD` don't follow.

**Issue statuses** (`services/workflow-states.ts`, web `components/TeamStatuses.tsx`): add, rename, reorder (drag, within a
type's group), delete. `position` is kept grouped by type in workflow order (backlog → canceled): every write renumbers the
team's statuses, so "the first status of a type" stays meaningful. Names are unique per team case-insensitively (they are
matched with `ilike`). Deleting asks for a replacement and moves its issues (trashed too) through the history; a team keeps at
least one status of every type (new issues, the done button and team moves rely on it). Renaming announces the status's issues
so Obsidian rewrites `status:`. `workflow_states.color` is still unused; types can't be changed. Web-only (no MCP tools).

**Sub-teams** (`teams.parentId`): at most 5 levels, no cycles — checked by the pure `services/team-tree.ts`
(mirrored client-side in `lib/teamTree.ts` so the parent picker only offers legal moves) under an advisory lock.
`listTeams()` returns tree order with `depth`; indent with `TeamIndent` in rows, or `PickerOption.indent` in pickers
(it indents only the list row, not the trigger). A team filter on `listIssues` includes the whole subtree
(`includeSubTeams: false` to opt out). Labels resolve through `services/labels.ts` (`labelIdsFor`: nearest of
team → ancestors, else a new label of the team) — don't insert labels directly. Moving a team calls
`detachInheritedLabels`, which gives the subtree its own copies of labels borrowed from ex-ancestors. Statuses,
cycles and estimates are _not_ inherited (every team has its own). Behavior spec: the OpenSpec capability `sub-teams`.

Team icons: `teams.icon` stores a lucide name (`flask-conical`); null = the key's first letter on a tile. Any lucide
icon can be picked. `TEAM_ICONS` (`components/TeamIcon.tsx`) is a bundled set of ~75 suggestions shown first; the full
set (~1,850, 150 KB gzipped) is `lib/lucideIcons.ts`, only ever imported dynamically so it is its own chunk, fetched when
the picker opens or a team uses a non-suggested icon (`useAllIcons`; the letter tile shows meanwhile). Names map to
components with `toPascal` (exact for every lucide name); names picked from the full set are made with `toKebab`, which
round-trips but differs from lucide's file name for ten icons (`arrow-up-01` vs `arrow-up-0-1`; both resolve). Look icons
up with `teamIconFor` / `useTeamIcon`, never `TEAM_ICONS[name]` or `icons[name]` (own keys only: `constructor`).
`TeamIcon` renders one anywhere a team appears; `TeamIconPicker` is the create dialog's and each `/teams` row's picker
(`team.update`). The server only checks the name's shape; an unknown name falls back to the letter tile.

### Sidebar pages (`packages/shared/src/sidebar.ts`, `services/sidebar.ts`, web `lib/sidebar.ts`, `components/SidebarPages.tsx`)

"Customize sidebar", and **the app's feature flags**: each person picks, per workspace, which pages show (always / when badged /
never) and in what order. Hiding a page deletes and blocks nothing: it moves to "More", and its address, the palette and shortcuts still work.

- `SIDEBAR_ITEMS` lists the pages and what a new person starts with (Agent, Checklist, Next actions and Initiatives hidden, Triage when badged).
  The server owner starts with everything in the first workspace. `mergeSidebar` fits a saved arrangement to the current list, so **a new page is one entry
  there plus one in `PAGES`** (`lib/sidebar.ts`); make an experimental one `start: 'never'`.
- The page on screen always has its row, hidden or not. Links to a hidden page inside other pages go with it: `useKeepsPage(id)` (the Projects switch's Next
  actions, a project's Initiatives unless it is in one).
- The agent is offered only where it answers (`useAgentOffered`: configured for this person, or they are the server owner, who is told what is missing).
- The phone menu follows the same arrangement, minus the pages that are tabs. Behavior spec: the OpenSpec capability `sidebar`.

### My issues (`services/my-issues.ts`, `routes/MyIssuesPage.tsx`)

Called "Issues" on screen. `/my-issues/:view?`, `G then M`: Assigned / Created / Subscribed / Activity, always the caller's own (`issue.mine`, a `sessionProcedure`).
The first three are grouped by status (`components/IssueGroups.tsx`, shared with `IssueListPage`) with finished issues folded away; Activity is flat, latest first.
Anything that changes who follows an issue must invalidate `issue.mine`. Behavior spec: the OpenSpec capability `my-issues`.

### Sidebar sections & Favorites (`components/SidebarSection.tsx`, `SidebarFavorites.tsx`, `services/favorites.ts`)

The sidebar's Favorites and Teams are `SidebarSection`s: the header folds the group shut, persisted per browser in
`sidebar-<id>-collapsed`; `actions` (icon buttons) show on hover. Favorites are a `favorites` table with one
nullable cascading FK per kind (issue / project / initiative / team, a CHECK makes exactly one set, each unique); a trashed
issue's row is kept but not listed. Starred from the star beside a page's breadcrumb (`FavoriteButton`) or the issue
right-click menu; the sidebar group is hidden while empty, rows drag to reorder (`favorite.reorder`, the full id list) and
right-click to remove. **Folders** (`favorite_folders`, one level, `favorites.folder_id`): the header's "Create folder"
names a new one in place; right-click renames/deletes (deleting moves its favorites out to where it was, never deletes
them); folding is per browser (`favorite-folders-collapsed`). Top-level folders and unfiled favorites share one
`sort_order`. A drop sends the whole arrangement (`favorite.arrange`); where a dragged row lands — and whether it is in a
folder, by dragging sideways — is the pure, unit-tested `lib/favoriteTree.ts` (a folder is dragged folded, with its
favorites); drops are queued like milestone reorders. Favorites also have "Move to folder". The list shows names/statuses that almost any write can change, so `main.tsx`'s `MutationCache`
invalidates it after every mutation instead of each mutation doing so. Web-only (no MCP tools). **Right-click menus** on every sidebar row (`components/SidebarContextMenu.tsx`): nav pages and
favorites get Open in new tab / Copy link (`SidebarLinkItems`); team rows add New issue (in that team), favorite, Issues /
Week board and Team settings (→ `/teams`). **Gotcha:** a Radix
`asChild` trigger (`ContextMenuTrigger`) merges `className` as strings, so a `NavLink` with a function `className`
inside one gets the function's source as its class — compute the class yourself (`useMatch`).

### Phone layout (`apps/web/src/components/BottomTabBar.tsx`)

Below `md` (30rem — deliberately small so a zoomed desktop browser stays desktop) the sidebar and the browser-style `TabBar` are hidden and `BottomTabBar` takes over — a floating,
icon-only pill: Inbox, All issues (lucide `Copy`), New issue, Projects, and a Menu
(`DropdownMenu`: Search → the palette, All teams → `/teams`, each team, Settings). All issues opens on the list (`/`); the list and the week
board are one tab, switched by the header's `ViewSwitch`. Tabs light up by path pattern (`/`, `/week`, `/team/:key`
and `/team/:key/week` → All issues), not `NavLink` prefix matching. The bar hides while a text field has focus (stand-in for the on-screen keyboard), and
`<main>` gets bottom padding on phones so it never covers the last row. `viewport-fit=cover` in `index.html` makes
`env(safe-area-inset-bottom)` non-zero.

The issue page on phones is `routes/IssuePhoneView.tsx` (same mutations, `useIsPhone()` in `IssueDetailPage`):
round back / "…" buttons, big title, the properties as `chip`-variant pickers (`PickerField`
`variant="chip"`, `components/Chip.tsx`) in one rounded panel, an activity timeline, and a floating comment composer
positioned against the visual viewport (hidden while another text field has focus, via `useFocusedTextField`). The project page does the same on phones (`phone` branch in `ProjectDetailPage`): status and target date as chips,
Milestones/Issues as big-heading sections with a round "+", 44px rows, milestone grip and delete always visible (no hover).
`PhoneHeader` / `RoundButton` (`components/PhoneHeader.tsx`) are the shared back / "…" bar of both pages. The activity timeline (`IssueActivity`) is shared with the desktop page. `BottomTabBar` returns null on `/issue/*` so the composer takes its spot.

On phones `CreateIssueDialog` renders `CreateIssueSheet` instead (same state, `useIsPhone()` in `lib/useViewport.ts`):
a full-height sheet — X, team pill, ↑ send; big title (Return moves to the description); a scrolling row
of property chips. It is a card with rounded corners, sized to `window.visualViewport` (`useVisualViewport`) so it
ends just above the keyboard: iOS doesn't resize the layout viewport for the keyboard, so `bottom: 0` would sit behind
it. Measure the layout viewport with `documentElement.clientHeight`, not `innerHeight` (iOS shrinks that with the
keyboard too). Its backdrop is opaque `bg-background`, not the dimming scrim: in the Home Screen app iOS paints the
status bar and the area behind the keyboard itself, in the page background, and nothing the page does reaches them —
tried on a device: a dimmed backdrop, `theme-color`, a band under the notch, content painted past the sheet, `<html>`'s
background. So the sheet floats on that one color instead of running under the keyboard. Don't use
`apple-mobile-web-app-status-bar-style: black-translucent` either: iOS then sizes the layout viewport short by the status
bar's height, so everything at `bottom` floats ~47pt too high. The due-date chip is covered by a
transparent native `<input type="date">` so the tap opens the phone's own picker. Text inputs on phones must be ≥16px
(`text-base md:text-sm`, like `Input`/`CommandInput`), or iOS zooms the page on focus.

### Command palette (`apps/web/src/components/CommandPalette.tsx`)

Cmd/Ctrl+K (or the sidebar "Search" button) opens it; `Layout` owns `paletteOpen`, mounts it, and disables the hotkey
while `CreateIssueDialog` is open. Its ⌘K binding passes `inFields` / `overDialogs`, so it works from inside a textarea. Commands are plain data (Navigation from `team.list`, Actions, Theme);
add a command by adding an entry. On an issue page (or the inbox's preview) an "Issue TSK-12" group comes first, above
search results; its "Move to team…" (`opensPage`) swaps the list for a nested page of teams (Backspace in the empty field or
Esc goes back), using `lib/useMoveToTeam.ts` like the issue's "…" menu. Issue search is client-side over `issue.list({ limit: 500 })`, fetched on first open,
listed only once the user types, with a "Go to TSK-812" fallback for identifiers older than that window. Behavior
spec: the OpenSpec capability `command-palette`.

- **cmdk's default filter is fuzzy and too loose** ("sett" lists half the commands, "tsk-99" ranks TSK-191 first), so
  the palette passes its own tiered `rank` filter (exact id → id prefix → label prefix → substring → all words). Don't
  drop it.
- **Radix Dialog has no `Dialog.Trigger` here**, so it restores focus to nothing (`<body>`) on close. The palette saves
  `document.activeElement` in `onOpenAutoFocus` and refocuses it itself. `Command.Dialog` hides these props, so the
  palette composes `Command` inside `Dialog.Root`.
- **A command that opens another dialog must run from `onCloseAutoFocus`** (`opensDialog` flag): while the palette is
  mounted its focus trap pulls the new dialog's autofocus straight back.

### Calendar feed (`services/ical.ts`, `services/calendar.ts`, `routes/calendar.ts`)

`GET /calendar.ics?token=CALENDAR_TOKEN`: open issues with a due date as all-day iCalendar events (UID = issue
uuid), which calendar apps subscribe to; Settings shows the URL. One-way and pulled — refresh timing is the calendar
app's. Unset `CALENDAR_TOKEN` = an HMAC of `SESSION_SECRET` (so hosted it works with no extra setting), or no
token at all when sign-in is off. That is the server owner's in the first workspace; in the others theirs is `?workspace=<slug>&token=` with an HMAC of the workspace's id, and
`CALENDAR_TOKEN` never opens them. Everyone else's token is `<userId>.<HMAC of workspace + user>`. A URL ends with its person's access to the workspace. `ical.ts` is pure (CRLF, 75-octet folding, TEXT escaping);
test it there. Behavior spec: the OpenSpec capability `calendar-feed`.

### Agent chat (`services/agent.ts`, `tools.ts`, `routes/agent.ts`, web `components/AgentPanel.tsx`)

The ⌘J agent: a chat that answers questions and changes things through the same operations as MCP. Behavior
spec: the OpenSpec capability `agent-chat`.

- **One tool table** (`src/tools.ts`, `TOOLS`): every tool is `{ name, description, input, write, run(args, ctx) }`.
  `mcp-tools.ts` registers it with `source: 'mcp'`; the agent maps it to AI SDK tools with `source: 'agent-chat'`.
  **Add a tool there, never in `mcp-tools.ts`** — both front doors get it. `write` is false for `list_*`/`get_*`
  (the web mirrors that rule to refetch after a write). No delete tools, on purpose.
- **`agent-chat` is an own source**: in `OWN_SOURCES` (no inbox for whoever asked, news to colleagues) and strict about label groups
  like `user`/`mcp`. The timeline shows it as "Agent" (`actorName`).
- **Chats are private**, to admins too. The web picks chat ids, so `createChat` answers an id that is someone else's with a 404
  and stores nothing. A model's own error text goes to the server owner only (`MODEL_FAILED` for the rest, a workspace's admins too): it may describe the server.
- **`claude-code` is for the server owner only** (it is their own Claude plan): `agent.status` tells the others so, `runAgentTurn` refuses
  before storing anything, and new triage suggestions aren't computed for them (ones already made are shown).
- **Turn** (`runAgentTurn`): `POST /agent/chat` (browser session only; the API token doesn't open it) with
  `{ chatId, message, context }` — the web sends only the new message and picks the chat id; the server creates the
  chat, stores the message, reloads the history, and streams `streamText` (`isStepCount(20)`) as a UI message stream.
  Page context is `{ kind, id }`; the server reads the record itself (`agent-prompt.ts` trims it). Instructions are
  two system messages: stable rules (an Anthropic cache breakpoint covers them and the tools) and the per-turn part.
- **The reply is stored from a tee of the stream**, not the SDK's `onEnd` — that never runs when the browser cancels
  (Stop, closed tab), and a stopped reply must be kept (`metadata.stopped`). Stop works through the request's abort
  signal: no tool runs after it. Tests inject a `MockLanguageModelV4` (`agent.db.test.ts`).
- **Model** (`lib/agent-model.ts`): `AGENT_PROVIDER` = `openai-compatible` (reuses `LLM_*`; `AGENT_MODEL` defaults to
  `LLM_MODEL`), `anthropic` (`ANTHROPIC_API_KEY` + `AGENT_MODEL`), or `claude-code` (the owner's Claude plan through
  `ai-sdk-provider-claude-code` + the Agent SDK; `AGENT_MODEL` defaults to `sonnet`). `agent.status` never returns a key.
- **`claude-code` runs its own loop**: the tool table goes in as an in-process MCP server (`taskapp`, tools named
  `mcp__taskapp__<tool>` — the panel strips the prefix), the instructions as its `systemPrompt`; `streamText` gets no
  `tools`/`instructions`. Locked down: `tools: []` (no shell/files/web), `allowedTools` = ours only,
  `permissionPrompts: 'none'`, `settingSources: []` (none of the machine's Claude Code settings/CLAUDE.md), cwd = tmp,
  no session persistence. Its subprocess env drops `ANTHROPIC_API_KEY`/`ANTHROPIC_AUTH_TOKEN`, because in `-p` mode a
  key (even an empty one from `.env`) beats the plan login. Auth: the Mac's `claude` login, or
  `CLAUDE_CODE_OAUTH_TOKEN` (`claude setup-token`) elsewhere; the plan login expires. `agent.status` asks
  `claude auth status --json` (`lib/claude-login.ts`, cached 60s; no CLI = can't tell = assumed fine) and the panel
  says to run `claude login` instead of failing on the first message.
- **A resent message is a retry**: when `message.id` is already stored, the messages after it are deleted
  (`deleteMessagesAfter`) before the turn runs, matching useChat's `regenerate()` on screen. The tool
  definitions are ~10k tokens: **Ollama's default 4096 context fails** ("prompt is longer than the context length") —
  run it with `OLLAMA_CONTEXT_LENGTH=32768` or a Modelfile `PARAMETER num_ctx 32768`. Small local models sometimes end
  a turn after thinking without acting; the panel says so.
- **Panel**: a fixed `section`, **not a Radix Dialog** (an open dialog suspends every bare-key shortcut, and this
  stays open while you work), floating just above **`AgentBar`** (the bottom bar, desktop only, at the bottom
  of `[data-main-panel]`: a tab per open chat, the Agent button, history). **Every open chat's conversation stays
  mounted** (hidden unless shown) and the panel is never unmounted after the first open — unmounting useChat ends its
  stream, and background chats must keep working. Each conversation reports `setBusy`, which drives the tab's
  spinner / unread dot. State is a module store (`lib/agentPanel.ts`; open tabs in `localStorage`
  `agent-open-chats`, pruned against `agent.list`) so ⌘J (`SHORTCUTS.agent`, `inFields`), the bar, the sidebar's
  "Ask agent", the palette and the phone menus share it. Minimize/Esc/⌘J hide the panel; "Close chat" closes the tab. The chip comes from the route
  (`lib/useAgentContext.ts`). Replies render with `react-markdown` + `remark-gfm` (no raw HTML).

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
- **MCP issues carry `url`** (`lib/issue-url.ts`, applied in `mcp-tools.ts` only — the agent chat doesn't get it): `PUBLIC_BASE_URL` + `/w/<slug>` (over HTTP; stdio has none = the first) + `/issue/<identifier>` on every issue object in a tool result, nested ones too. Built from the setting, never the request's Host; unset = no `url`.
- **Never mount a router-wide `use('*', bearerAuth)`** before the static-file/SPA routes: it also gates the web app
  itself. `routes/connectors.ts` scopes the token check to its own paths for this reason.
- **Never call `queryClient.clear()` while `AuthGate` is mounted.** It deletes the session query the gate observes,
  which then never notices the change. Remove everything _except_ the session key (see `SettingsPage`).
- **macOS ships bash 3.2.** In a `${VAR:?message}` inside double quotes an apostrophe starts a quote and breaks the
  script. Syntax-check shell scripts with `/bin/bash -n`.
- **Test browser automation lies about Enter.** The in-app browser sends key events with an empty `key`, so forms don't
  submit on Enter — click the button (`form.requestSubmit()` / `button.click()`) instead of assuming a bug.

- **Editing files under a running `pnpm dev` restarts the API** (tsx watch). Test destructive/sync work against a
  scratch database + vault on other ports (`DATABASE_URL`, `PORT`, `OBSIDIAN_VAULT_PATH` env vars override `.env`;
  `API_URL` points a second Vite at a second API), never against real data or the owner's real vaults.
- **A disabled connector must not look started.** `start()` returns a stop function only when it's actually running;
  the runtime opens a LISTEN connection iff at least one did. (An earlier version counted every connector with a
  `start`, so hosted mode held an idle LISTEN connection and exceeded the pool cap — found by a connection-count test.)
- **Test TLS and Supabase behavior locally**, don't guess: a Postgres container with a self-signed cert plus
  `create role anon` reproduces both the cert rejection and the Data API exposure.
- **chokidar** needs `awaitWriteFinish` — Obsidian autosaves every ~2s while typing.

## Code Style

- 2-space indent, single quotes, semicolons, 100-char lines (Prettier). TypeScript strict; avoid `any`.
- `verbatimModuleSyntax` is on: use `import type` / `type` specifiers for type-only imports.
- Tailwind v4, CSS-first: theme tokens live in `apps/web/src/index.css` under `@theme`. No `tailwind.config.js`.
  UI primitives are shadcn/ui components in `apps/web/src/components/ui/` (see UI components).
- Conventional commits (`feat:`, `fix:`, `refactor:`).

## Not built yet (planned)

Optimistic updates / true local-first sync · an Obsidian sync agent for a _hosted_ deployment (the
same connector running on the Mac against the hosted API) · cycles UI ·
job scheduler for connector `pull()` (`pg-boss`, no Redis) · Obsidian: configure the vault from Settings instead of
`.env`, sync comments/projects/relations · embeddings/semantic search (`pgvector` is already in the DB image) ·
more connectors · Tauri wrapper + global quick-add hotkey.
