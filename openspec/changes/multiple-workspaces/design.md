# Design

## Context

See `proposal.md` for motivation. What in the code shapes the approach:

- **Nothing filters by workspace.** About 370 query sites in 30 service files assume one. A missed one shows one group's work to another.
- **Names are unique across the server:** team keys, assignee names, initiative labels, `(source, external_id)`, connector ids, and one intake team.
- **`TSK-12` is not an id.** Two workspaces can both have it, and old identifiers are looked up in history.
- **Role and access live on `users`.** There is one owner, and `ownerActor()` finds them for the API token, stdio MCP and Obsidian.
- **`ownerProcedure` means two things:** the workspace's owner, and the person who runs the server.
- **The server's database role skips row-level security.** `migrate.ts` relies on that to lock down Supabase's Data API.

Terms: the **first workspace** is the one that exists today. The **server owner** is the account `OWNER_PASSWORD_HASH` controls.

## Goals / Non-Goals

**Goals:**

- A forgotten workspace is a type error where possible, and a failing test where it isn't.
- A server with one workspace behaves as it does today, including old links, tokens, webhooks and calendar subscriptions.

**Non-Goals:**

- Isolation against someone with access to the database.
- Serving many unrelated customers: no quotas, billing or per-workspace limits.

## Decisions

### 1. A `workspace_id` column, not a database or schema each

New tables:

- `workspaces`: `id`, `slug` (unique), `name`, `created_at`. The first workspace has a fixed id, written by the migration and known to the code (`FIRST_WORKSPACE`), so nothing has to be looked up or marked to find it.
- `memberships`: `(workspace_id, user_id)` as primary key, `role`, `deactivated_at`, `created_at`. A partial unique index allows one owner per workspace.

| Gets `workspace_id`                                               | Uniqueness becomes                                                    |
| ----------------------------------------------------------------- | --------------------------------------------------------------------- |
| `teams`                                                           | `(workspace_id, key)`; one intake team per workspace                  |
| `issues`                                                          | unchanged                                                             |
| `projects`, `initiatives`                                         | none                                                                  |
| `initiative_labels`, `assignees`                                  | `(workspace_id, lower(name))`; people also `(workspace_id, user_id)`  |
| `external_links`, `connector_state`                               | `(workspace_id, source, external_id)`; `(workspace_id, connector_id)` |
| `favorites`, `favorite_folders`, `checklist_items`, `agent_chats` | unchanged                                                             |
| `account_links` (invites), `oauth_codes`, `oauth_tokens`          | unchanged                                                             |

Everything else (statuses, labels, comments, history, reminders, rules…) belongs to a row above and is reached through it.

`issues` could be reached through its team, but it is the most queried table, so it carries its own copy. A composite foreign key to `teams (id, workspace_id)` keeps the two equal.

_Alternatives:_

- **A Postgres schema or database per workspace.** Queries couldn't leak, but every migration would run once per workspace, the enums are created in `public`, and each would need its own connections. Supabase's pooler caps those.
- **Row-level security.** The usual backstop, but it needs a second database role and a transaction around every request. Some requests wait over a minute for a model and deliberately run outside one. It can be added later on top of this column.

### 2. `Scope` is required, like `Actor`

```ts
type Scope = { workspaceId: string };
type Actor = Scope & { source: string; userId: string | null };
```

Reads take a `Scope`, writes an `Actor`. Neither has a default, so the compiler finds every caller, as it did for `Actor`. Jobs that cover every workspace (trash purge, recurring issues) say so in their name and act on each row in that row's workspace.

The compiler can't tell that a query _uses_ the scope. So:

- every id or identifier from a client is resolved through one helper per table that takes the scope. An id from elsewhere is "not found", with the same message as one that doesn't exist;
- this includes ids inside input: project, milestone, assignee, parent, labels, triage rule targets, reorder lists;
- **an isolation test lists every tRPC procedure and every tool** and runs each from workspace B with workspace A's ids. A procedure with no case fails the test, so new ones can't skip it.

Checked in PR A by removing each of the 132 filters in turn: the tests fail for all but six. Those six narrow a query to ids that are already the workspace's (a walk up the team tree, a milestone's counts, a re-read after a scoped update), so removing one changes no result.

### 3. The request names its workspace, and membership is checked every time

The web sends `X-Workspace: <slug>` on `/trpc` and `/agent/chat`. The context loads the membership and gives procedures `workspace`, `role`, `person` and `actor`. Not a member, removed, or no such workspace all give the same 404. Without the header, it is the first workspace, which keeps scripts using `API_TOKEN` working. Membership is still checked.

The cookie stays `{ uid, v }`, so nobody is signed out by the upgrade. The workspace isn't stored in it, because two browser tabs can be in different workspaces.

### 4. `/w/<slug>` as the router's base path

`BrowserRouter` gets `basename="/w/<slug>"`, so routes and `<Link>`s don't change. What does change:

- **Full links:** about a dozen places join `window.location.origin` and a path. They use one `appUrl()` helper. `lib/tabs.tsx` must also strip the base path when it reads `location` or a link.
- **Old links** (`/issue/TSK-12`) redirect to the first workspace. Someone who isn't in it sees "not found". Sending them to their own workspace could open a different TSK-12.
- **`/`** opens the workspace last used in this browser, else the person's oldest one.
- **`/join` and `/connect`** stay outside.

Switching is a full page load. Cached queries, streaming agent chats and module state all go, so nothing needs clearing by hand. The cost is a stopped agent reply, which is kept as a stopped one, as when closing the tab.

In browser storage, open tabs, open chats, recent issues, folded teams and folded favorites get the slug in their key. The first workspace keeps today's keys. Theme and sidebar width stay shared.

_Alternative:_ a subdomain per workspace. It needs wildcard DNS and certificates, which a self-hosted server often lacks.

### 5. Role and access move to the membership

`users.role` is replaced by `memberships.role`, and `users.is_server_owner` marks the one server owner. `memberships.deactivated_at` removes someone from one workspace. `users.suspended_at` is new, and means suspended everywhere.

`users.role` and `users.deactivated_at` stay in the database for one release, for the previous version only (see the Migration Plan).

| Procedure                                     | Who                                                       |
| --------------------------------------------- | --------------------------------------------------------- |
| `procedure`, `sessionProcedure`               | an active member                                          |
| `adminProcedure`                              | the workspace's owner or an admin                         |
| `serverOwnerProcedure` (was `ownerProcedure`) | the server owner, where they are a member                 |
| `accountProcedure` (new)                      | a signed-in person, no workspace: list theirs, create one |

`apiAccess` stays with the server owner for good. Agent chats, OAuth approval and the calendar URL stay with the server owner until `team-workspaces` PR 3 makes them personal. **Until then, people who own other workspaces don't have these three.**

**Someone with no active membership can't sign in.** This keeps today's meaning of removing a person. Losing the last membership also raises `session_version`. Creating a workspace needs an active membership, which everyone signed in has.

### 6. Names belong to the workspace

A person has one `assignees` row per workspace, so names stay unique against that workspace's agents. Creating or joining a workspace suggests the name and picture from the person's current one. Email and password belong to the account.

### 7. Invites work with or without an account

An invite carries its workspace. Creating one never says whether the email has an account elsewhere. Opening the link does, because whoever holds it needs to know what to enter:

- **No account:** choose a name and password, as today.
- **Has an account:** enter its password, or just confirm if already signed in as that email. Someone removed from every workspace can't sign in, so accepting checks the password itself, with the login's rate limits.
- **Signed in as someone else:** the page names the invited email and offers to sign out.

### 8. Admins can only reset passwords of people who are theirs alone

A reset link takes over an account, and an account now opens several workspaces. An admin of one could otherwise use it to enter another. So an admin can create one only if they are an admin of **every** workspace the person is an active member of. The server owner can reset anyone but themselves. The check runs again when the link is used, in case the person joined somewhere meanwhile.

### 9. What the server owner controls

Workspaces belong to whoever created them, so the server owner has no access unless invited. They still pay for the server and answer for it. Settings gets a **Server** section only they see: each workspace's name, owner's email and number of members, and each account with Suspend and Restore. No content is shown.

A suspended owner's workspace keeps working for its other members.

### 10. AI

The model is the server's. Prompts, page context and duplicate candidates are built from scoped reads. `AGENT_PROVIDER=claude-code` runs on the server owner's personal Claude plan, so with it triage suggestions run only in workspaces the server owner belongs to. PR 3 narrows this further.

### 11. Connections

- **MCP:** a token belongs to one workspace, chosen on the consent page among those the approver can connect. `/mcp/<slug>` is also accepted, with its own OAuth metadata, and fixes the choice, so two workspaces can be two connectors. Its sign-in address is its own too (`/oauth/authorize/<slug>`), for clients that send no `resource`. A token used at another workspace's address gets 403. `/mcp` with `API_TOKEN` is the first workspace; at `/mcp/<slug>` it must be one the server owner is in.
- **Stdio MCP:** the first workspace, or `WORKSPACE=<slug>`.
- **Issue `url`s** include the workspace's path.
- **Webhooks and pull:** `?workspace=<slug>`. A header isn't an option for many senders.
- **Obsidian:** one vault, one workspace, set by `OBSIDIAN_WORKSPACE`. Change events carry the workspace, and a connector's context only delivers its own.
- **Calendar:** `/calendar.ics?workspace=<slug>&token=…`, the token derived from `SESSION_SECRET` and the workspace's id. `CALENDAR_TOKEN` and today's URL keep meaning the first workspace.

## Risks / Trade-offs

- **[A missed filter shows one group's work to another]** → Decision 2: required types, one lookup helper per table, and a test that covers every procedure and tool. PR A ships and runs with one workspace before a second can exist.
- **[Anyone you invite can create workspaces and invite people you don't know]** → Chosen on purpose. The Server section shows who is there and can suspend them.
- **[PR A is large and changes nothing visible]** → The isolation test covers every procedure and tool, and the previous version was run against the migrated schema.
- **[The previous version still serves during the PR A deploy, and is what a rollback starts]** → The migration keeps what it needs for one release: `users.role` and `users.deactivated_at`, kept equal to the first workspace's membership by triggers in both directions, a first-workspace default on `workspace_id`, and the old unique index on `connector_state`. A default could file rows in the wrong workspace silently once there are two, so all of it goes before that (task 3.0).
- **[Claude may refuse two connectors on one server]** → Not verified. Separate addresses are the best chance; task 6.2 tries it before building on it.
- **[Two workspaces with the same `TSK` prefix are easy to confuse]** → The create dialog suggests a prefix from the workspace's name.
- **[The slug can't be changed]** → Links, connectors and calendars contain it. The dialog says so before creating.

## Migration Plan

1. Back up the database and try the migration on a copy.
2. PR A's migration creates the first workspace (name "Tasks", slug `main`), a membership for every account with its role and access, fills in `workspace_id` everywhere, then swaps the unique constraints.
3. Deploy PR A. Check that lists, counts, Claude, the calendar and webhooks are unchanged.
4. Deploy PR B, starting with the migration that removes what PR A kept for the previous version, then PR C, then `team-workspaces` PR 3.

**Rollback:** PR B and PR C can be reverted while only the first workspace exists. PR A can be too, until PR B removes what it kept for the previous version. After that, or once a second workspace exists, it needs the backup.
