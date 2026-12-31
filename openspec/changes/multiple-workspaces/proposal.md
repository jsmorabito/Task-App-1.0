# Proposal: Multiple workspaces

## Why

One server is one workspace today: everyone who joins sees every team and issue. Someone who shares a server with a colleague, a friend's group or a side project needs each of those to be separate, without running and paying for another server.

## What Changes

Delivered as three PRs, in order, **before PR 3 of `team-workspaces`**, so that each person's inbox and favorites are only reworked once.

**PR A: Separate the data.** Everything belongs to a workspace, and everything that exists goes into the first one. Nothing looks different.

**PR B: Create and switch**

- Anyone with an account can create a workspace and becomes its owner. It starts with one team.
- A switcher at the top of the sidebar, in the phone menu and in the command palette.
- Every page has its workspace in its address (`/w/acme/issue/TSK-12`). Existing links keep opening the first workspace.
- One sign-in covers all of a person's workspaces. Role, name and picture belong to each workspace.
- People are invited to one workspace. Someone who already has an account joins with it.
- Removing a person removes them from one workspace. The server's owner can suspend an account everywhere.

**PR C: Connections.** Claude, the calendar feed, webhooks and Obsidian can each be pointed at a workspace. Without a choice they keep using the first one.

**Front doors:** web UI, MCP and webhooks change. The `Connector` interface doesn't. **The schema changes** in PR A only.

## Capabilities

### New Capabilities

- `workspaces`: creating, naming and switching workspaces, their addresses, the separation between them, and the upgrade.
- `workspace-membership`: roles, invites, removal and password resets when a person can be in several workspaces, and the server owner's controls.

### Modified Capabilities

- `command-palette`: commands to switch workspace and create one.
- `mcp-connector`: a connection reaches exactly one workspace.
- `calendar-feed`: a feed covers exactly one workspace.

`accounts` also changes, but it is still a delta in `team-workspaces`. It is updated there when PR B lands (task 4.8).

## Impact

- **Server:** nearly every service (about 370 query sites in 30 files), the tRPC context, sessions, invites, OAuth, connectors, events, and one migration.
- **Web:** the router's base path, places that build a full link, browser storage, the sidebar, the join page and People settings.
- **Operations:** no new required setting. One optional setting, `OBSIDIAN_WORKSPACE`.
- **`team-workspaces` PR 3:** its per-person data is also per workspace. Its plan is updated with this one.
- **`issue-images` (planned, not built):** it serves files to any signed-in session. That is no longer enough: it must check the image's workspace.

## Non-goals

- Deleting a workspace, transferring its ownership, leaving one, or changing its address after creation.
- Moving issues between workspaces, or views that combine them.
- Private teams inside a workspace.
- Open sign-up: an account still starts with an invite.
- Hiding data from whoever runs the server. They hold the database.
- Separate AI models or keys per workspace.
