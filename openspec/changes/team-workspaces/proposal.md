# Proposal: Team workspaces

## Why

Task App has one owner, one password and no users. A small team that wants an open-source, self-hosted Linear alternative can run the server today, but can't use it together: two people sharing the password are the same person in every comment, assignment and inbox. This change lets one self-hosted server be shared by a team, meeting a simple test: "I can invite my colleague, and we both see the same thing."

## What Changes

Delivered as three PRs, in order. PR 3 comes after the separate change `multiple-workspaces`, so everything it makes per-person is also per workspace. Each can be deployed on its own, and a server with one person keeps working throughout.

**PR 1: Accounts and access**

- People have an account (name, email, password) and a role: one **owner**, plus **admins** and **members**. Everyone sees every team and issue.
- Admins invite people with a single-use link that they send themselves. The server needs no email service. The same kind of link resets a forgotten password.
- Admins can change roles, and deactivate or reactivate a person. Deactivating cuts off access at once and keeps the person's work.
- Only admins can delete things for good.
- The existing owner's account is created from `OWNER_PASSWORD_HASH`, so an existing server upgrades with no new settings. **Everyone signs in again once.**
- Until PR 3, the owner's private areas (agent chats, connected Claude apps, calendar URL) stay owner-only.

**PR 2: Identity**

- People can be assigned issues next to agents, and "me" means whoever is asking.
- Comments, issue history, project comments and project updates record the person as well as the source: "Sam", "Claude (Sam)", "Agent (Sam)".

**PR 3: Per-person state**

- Each person gets their own inbox, reminders, favorites, checklist, agent chats, connected Claude apps and calendar URL.
- **BREAKING (behavior):** the inbox becomes subscription-based. A person hears about issues they created, are assigned to, commented on or subscribed to. The owner is subscribed to every existing issue and to those created by webhooks and connectors, so a one-person inbox is unchanged.

**Front doors:** web UI, MCP and the agent chat change. Connectors keep their interface and act as they do today. **The schema changes** in every PR.

## Capabilities

### New Capabilities

- `accounts`: sign-in, invites, password resets, roles, deactivation, and the upgrade from the single password.
- `activity-attribution`: which person is recorded and shown for each comment and change.
- `personal-inbox`: subscriptions, what each person is notified about, and per-person read and archive marks.
- `personal-state`: favorites and the checklist belong to one person.

### Modified Capabilities

- `assignees`: people as well as agents; "me" is the caller.
- `triage`: issues created by any person skip triage, not only the owner's.
- `project-activity`: comments record a person; only the author or an admin can delete one.
- `initiatives`: deleting an initiative is permanent, so it needs an admin.
- `issue-reminders`: one pending reminder per person per issue.
- `agent-chat`: chats are private to a person; the owner's Claude plan is not shared.
- `mcp-connector`: a connection belongs to the person who approved it.
- `calendar-feed`: each person has their own URL.

## Impact

- **Server:** `auth.ts`, `routes/auth.ts`, `trpc/trpc.ts` and every service that takes a `source`; new `services/users.ts` and `services/invites.ts`; three migrations.
- **Web:** login, a join page, Settings → People, assignee pickers, both timelines, the inbox, and the subscribe control.
- **Operations:** no new required setting and no new dependency. `API_TOKEN`, the local MCP server, webhooks and Obsidian act for the owner.
- **In-flight work:** `issue-images` serves files to any signed-in session, which stays correct because everyone sees every issue.

## Non-goals

- Several workspaces on one server (planned separately in `multiple-workspaces`), or private teams and per-team permissions.
- Open sign-up, email delivery, SSO/OAuth sign-in, two-factor sign-in.
- Live updates. A colleague's change appears on refocus or the next fetch, as Claude's changes do today.
- **Protection against two people editing one description at once.** The last save wins. See the risk in `design.md`; this should be the next change after these three.
- @mentions, comment replies, comment editing, and guests.
- Importing GitHub issues.
- Choosing a license and making the repository public.
- Transferring ownership to another person.
