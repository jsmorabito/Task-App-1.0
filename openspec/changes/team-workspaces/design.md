# Design

## Context

See `proposal.md` for motivation. What in the code shapes the approach:

- **Sessions carry no identity.** The cookie is a signed expiry (`auth.ts`). `isAuthenticated()` returns a boolean, and the tRPC context is `{ authed, session }`.
- **`source` is a channel, not a person.** `user`, `mcp`, `agent-chat` or a connector id is stored as text on history, comments and more. Most service functions default it: `source = 'user'`.
- **The owner is an `assignees` row.** `assignee_kind` is `owner | agent`, with a unique index allowing one owner. `"me"` resolves to it.
- **Personal state has no person.** `inbox_state` is keyed by issue; `favorites` has a unique constraint per target; `issue_reminders`, `checklist_items`, `agent_chats` and the OAuth tables have no owner column.
- **The API token opens most tRPC procedures.** `main.ts` sets `authed: session || hasApiToken(c)`. CLAUDE.md says the token doesn't open `/trpc`; the code is what counts here.

## Goals / Non-Goals

**Goals:**

- Every PR can be deployed alone, and none exposes one person's private data to another.
- A forgotten identity is a type error, not a silently wrong name.
- A one-person server behaves as it does today.

**Non-Goals:**

- Tenant isolation. PRs 1 and 2 assume one workspace. `multiple-workspaces` adds `workspace_id` before PR 3.
- A general permission system. There are three roles and a short list of admin-only operations.

## Decisions

### 1. Accounts are a `users` table, linked to an `assignees` row

`users`: `id`, `email` (nullable, unique on `lower(email)`), `password_hash` (nullable), `role` (`owner | admin | member`), `session_version`, `deactivated_at`, `created_at`. A partial unique index allows one `owner`.

`assignees` gains a unique `user_id`. The `owner` enum value is renamed to `person`, the one-owner index is dropped, and a CHECK requires `user_id` exactly for people. The display name and picture stay on `assignees`, which already keeps names unique across people and agents and keeps pictures out of issue payloads.

Old history snapshots contain `kind: 'owner'`. The web reads that as a person; rows aren't rewritten.

_Alternative:_ credentials on `assignees`. Rejected: that table is returned to every client, and one careless select would leak password hashes.

### 2. Signed cookies stay, with a user id and a version

The payload becomes `{ uid, v, exp }`. Each request loads the user by primary key and rejects a mismatched `session_version` or a deactivated account. Changing a password or deactivating bumps the version, which signs that person out everywhere.

_Alternative:_ a session table, which also allows revoking one device. Not needed yet, and it adds writes. An auth library was also considered: it would bring its own schema and email assumptions for little gain, since scrypt, signing and rate limiting already exist.

### 3. The owner is seeded from `OWNER_PASSWORD_HASH`

The migration creates the owner's user row and links the existing owner assignee, nickname included. At boot, the server copies `OWNER_PASSWORD_HASH` into it and remembers which value it applied (`users.seed_hash`).

- **Same value on later boots:** nothing happens, so a password changed in the app sticks.
- **New value:** it is applied, the owner's sessions end and their email is cleared (nothing verified it, so it may be a typo). Until they set it again, an address no other account has signs in as the owner. This keeps today's way of recovering from a lost password, and needs no shell access on the host.
- **Email:** the owner starts without one. While the owner is the only account and has no email, the login page asks for a password only. Setting an email is required before the first invite.
- **Sign-in off** (no hash, local development): every request is the owner. Inviting is unavailable.

### 4. Invites and resets are single-use links

`account_links`: `token_hash`, `kind` (`invite | reset`), `email`, `role`, `user_id` (resets), `created_by`, `expires_at`, `used_at`. The token is random, stored only as a SHA-256 hash, and consumed by a conditional `UPDATE`, as OAuth codes are. Invites last 7 days and resets 24 hours.

The link is `/join#<token>`. A fragment isn't sent to the server, so the token stays out of access logs. The admin copies the link once and sends it however they like.

An admin can't create a reset link for the owner, since using it would let them take over that account.

### 5. Procedures by access level

| Procedure          | Who                     | Used for                                                    |
| ------------------ | ----------------------- | ----------------------------------------------------------- |
| `procedure`        | session or API token    | workspace data                                              |
| `sessionProcedure` | session                 | personal data                                               |
| `adminProcedure`   | session, owner or admin | people, permanent deletion                                  |
| `ownerProcedure`   | session, owner          | PR 1: private areas not yet per-person. Always: `API_TOKEN` |

The context gains `user`. Inbox, reminder, favorite and checklist procedures move to `sessionProcedure` in PR 3, so a script calling those over `/trpc` with `API_TOKEN` must use `/mcp` instead.

`ownerProcedure` guards `agent.*`, `POST /agent/chat`, `oauth.*` and the calendar URL in PR 1, and comes off each in PR 3 as it becomes personal. It stays on `apiAccess`, which shows `API_TOKEN` in Settings: the token acts for the owner, so anyone who could read it would have the owner's access.

### 6. An explicit, required `Actor`

```ts
type Actor = { source: string; userId: string | null };
```

It replaces the trailing `source` argument in services **with no default**. Today, forgetting the argument means "the owner did it". With several people that would be a wrong name on someone's work, so the compiler should find every caller.

_Alternative:_ `AsyncLocalStorage`. Less churn, but a missing context fails only at runtime, and background jobs and connectors have no request to take it from.

| Entry point                               | `source`                   | `userId`                                             |
| ----------------------------------------- | -------------------------- | ---------------------------------------------------- |
| Web                                       | `user`                     | session user                                         |
| Agent chat                                | `agent-chat`               | chat's owner                                         |
| `/mcp` with OAuth                         | `mcp`                      | person who approved it (from PR 3; the owner before) |
| `/mcp` with `API_TOKEN`, local MCP server | `mcp`                      | owner                                                |
| Obsidian                                  | `obsidian`                 | owner                                                |
| Webhooks, other connectors                | connector id               | none                                                 |
| Triage rules, recurring issues            | `triage-rule`, `recurring` | none                                                 |

`API_TOKEN` acts for the owner because existing clients depend on it, such as the Local Chat app's checklist sync. Anyone holding the token already has the host's trust.

### 7. Attribution is a nullable `user_id` beside `source`

Added to `issue_history`, `comments`, `project_comments` and `project_updates`. Existing rows from `user`, `mcp`, `agent-chat` and `obsidian` are backfilled to the owner. Users are never deleted, so the names always resolve.

**History coalescing must compare `user_id` too.** All four "same source within 5 minutes" checks in `history.ts` compare only `source`. Left alone, two people editing one field would merge into one entry, or one person's undo would erase the other's.

### 8. "me" is resolved from the actor

`resolveAssignee` takes the actor. With no person behind it, `"me"` is rejected. Two callers convert the owner to `"me"` with nobody asking, the triage rule action and the recurring spawn, and must use the assignee's id instead (not the name: an owner on their own is called "Me"). The web sends the assignee's id for everyone, since a cached name may be stale.

An unknown name still creates an agent, so a person's name can already be taken by an agent. Joining with a taken name is refused with a message.

### 9. Inbox by subscription

`issue_subscriptions (issue_id, user_id, subscribed, since)`, with the pair as primary key. Creating, being assigned or commenting inserts a row with `ON CONFLICT DO NOTHING`, so an explicit unsubscribe (`subscribed = false`) is never undone by later activity. An issue created with no person subscribes the owner.

`since` limits what counts to activity from then on, so being assigned to or commenting on an old issue doesn't bring its whole past along as unread. Null means from the start: creators, whoever is assigned at creation, and the owner's backfilled rows. Someone a triage rule assigns also sees the change that brought the issue in, as the rule's own changes are never news. Subscribing again keeps the old `since`.

`inbox_state` gets `user_id` in its key. `listInbox(userId)` keeps deriving events at read time and:

- joins the person's subscriptions;
- drops their own direct changes (their `user_id` and a source in `DIRECT_SOURCES`: web, Obsidian, agent chat), so Claude's work on their behalf still shows, as today;
- drops `triage-rule` and `recurring` events;
- drops title, description and label edits by other people, which would flood it while someone types;
- unions in their own due reminders.

The migration subscribes the owner to every existing issue.

_Alternative:_ everyone hears about everything. Simple, but unusable beyond two people.

### 10. Per-person tables

| Table                                                                   | Change                                                                 |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `issue_reminders`, `checklist_items`, `favorite_folders`, `agent_chats` | `user_id` not null                                                     |
| `favorites`                                                             | `user_id` not null; each unique constraint becomes `(user_id, target)` |
| `oauth_codes`, `oauth_tokens`                                           | `user_id` not null                                                     |

These tables already have a `workspace_id` from `multiple-workspaces`. A person has a separate inbox, favorites, checklist and chats in each workspace, so every query filters by both. All existing rows go to the owner of their workspace (chats and connected apps: the server owner). Existing issues are subscribed to by their workspace's owner. Every query filters by user, including those that already have an id. Two need particular care:

- **`createChat`** returns the existing row when an id is taken. The web picks chat ids, so without an ownership check it would return someone else's chat. `/agent/chat` must answer 404 for a chat that isn't the caller's.
- **OAuth clients** can be shared by two people, so Disconnect deletes the caller's tokens and codes, not the client row.

### 11. The owner's Claude plan stays the owner's

`AGENT_PROVIDER=claude-code` runs on one person's Claude login. With that provider, the agent chat and new triage suggestions run only for the server owner; others see that the agent isn't available to them. With `anthropic` or `openai-compatible`, everyone uses the server's model at the host's cost. The host's raw model errors go to the server owner only, since they can contain endpoint details, and anyone with an account can be the admin of a workspace they create.

### 12. Calendar URLs

The token becomes `<userId>.<HMAC(SESSION_SECRET, 'calendar-feed:' + workspaceId + ':' + userId)>`, checked against an active membership. The owner's existing URL (`CALENDAR_TOKEN` or the old derived token) keeps working. The feed's content doesn't change.

## Risks / Trade-offs

- **[Lost descriptions]** Two people with the same issue open can overwrite each other, and history doesn't store description text, so the lost version can't be recovered. → Out of scope, but it should be fixed before a team relies on this: refuse a save based on an outdated version and keep the author's text in the editor.
- **[A personal query without a user filter leaks data]** → `sessionProcedure` passes the user explicitly, personal service functions require a `userId`, and each table gets a two-person database test.
- **[The `Actor` change touches most services]** → It lands as its own commit in PR 2 with no behavior change, driven by type errors.
- **[Invite links can be forwarded]** → Single use, 7 days, revocable, and the People page shows who joined.
- **[Open client registration for OAuth]** → Unchanged: consent still needs a signed-in person.
- **[The rate limiter is in memory]** → Enough for one process. It counts per address and, with a higher limit, per account, so one stranger can't easily lock someone out. Unknown emails still run scrypt, so timing doesn't reveal who has an account.
- **[Colleagues see stale data]** → Refocus refetches after 10 seconds. Live updates are a separate change.

## Migration Plan

1. Back up the database. Each PR has one migration, applied at boot.
2. Deploy PR 1. Everyone signs in again; the owner uses the same password.
3. Deploy PR 2, then PR 3. Invite people after PR 3 if separate inboxes matter, or after PR 1 if a shared inbox is acceptable for a while.

**Rollback:** PR 1's schema is additive except for the renamed enum value, which older code can't read. After any of the three, rolling back means restoring the backup. Test each migration on a copy of the real database first.
