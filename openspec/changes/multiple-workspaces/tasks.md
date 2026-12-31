# Tasks

## 1. PR A: Scope through the services

No behavior change; its own commit.

- [x] 1.1 Add `Scope`, make `Actor` extend it, and require one of them in every service function that touches workspace data. Give the cross-workspace jobs explicit names. Verify `pnpm typecheck` passes with no default anywhere and all existing tests pass.
- [x] 1.2 Add one scoped lookup helper per table and use it for every id and identifier that comes from input, nested ones included. Verify by searching for lookups by bare id outside the helpers.
- [x] 1.3 Carry the workspace on change events, and create connector contexts for one workspace. Verify the Obsidian and generic connector tests pass.

## 2. PR A: Schema and filters

- [x] 2.1 Add `workspaces`, `memberships`, `users.is_server_owner` and `workspace_id` as in design decision 1, run `pnpm db:generate`, and write the backfill by hand. Verify on a copy of a real database that row counts match, no `workspace_id` is null, and each person keeps their role and access.
- [x] 2.2 Filter every read and write by scope, including raw SQL, identifier history, full-text duplicates, counts, inbox, favorites, checklist and agent chats. Verify with 2.4.
- [x] 2.3 Read role and access from the membership, split `ownerProcedure` as in decision 5, and make workspace resolution (header, else first) part of the tRPC and `/agent/chat` context. Verify the existing access tests pass, and that an unknown workspace and one you aren't in give the same 404.
- [x] 2.4 Add the isolation database test: two workspaces with the same team key, names and labels; every tRPC procedure and tool called from one with the other's ids. Verify it fails when a procedure or tool has no case, and when any one filter is removed (six that only narrow already-scoped ids excepted: design decision 2).
- [x] 2.5 Run recurring issues, trash purge and triage rules with two workspaces in a database test. Verify each row is handled in its own workspace.
- [x] 2.6 Update CLAUDE.md, then run `pnpm typecheck`, `pnpm test` and the database tests. Check in the browser and over `/mcp` that a one-workspace server is unchanged, signed in with a session from before the migration.

## 3. PR B: Workspaces on the server

- [x] 3.0 Remove what migration 0034 kept for the previous version, once PR A has run for a while: the `legacy_*` triggers, functions and index, `users.role`, `users.deactivated_at` and every `workspace_id` default. It must ship before a second workspace can be created. Delete `workspaces-migration.db.test.ts`. Verify that an insert without a workspace fails.
- [x] 3.1 Create and rename a workspace, with its first team and the creator's name and picture. Verify with a database test, including a taken address and two simultaneous creates.
- [x] 3.2 Return a person's workspaces from the session endpoint. Verify a removed membership is missing from it.
- [x] 3.3 Make invites belong to a workspace and let an existing account accept with a session or its password. Verify with tests for every "Invite to a workspace" scenario, and that wrong passwords count towards the limits.
- [x] 3.4 Remove and restore per workspace, ending sessions only with the last one. Verify both scenarios with a router test.
- [x] 3.5 Restrict reset links as in decision 8, when created and when used. Verify with a test for each scenario.
- [x] 3.6 Add the server owner's list, suspend and restore. Verify that others are refused, that the response has no content, and that the server owner can't be suspended.
- [x] 3.7 Keep `claude-code` out of workspaces the server owner isn't in. Verify with the mock model that no call is made.

## 4. PR B: Workspaces on the web

- [x] 4.1 Serve the app under `/w/<slug>`, redirect old links and `/`, and add the "no access" page. Verify each "Addresses" scenario in the browser, and that `/join` and `/connect` still open.
- [x] 4.2 Build full links with `appUrl()`, and make the tab strip handle the base path. Verify copy link, open in new tab and tab restore from the issue, project, initiative and sidebar menus, and search for remaining `location.origin` uses.
- [x] 4.3 Send the workspace on every request, `triage.suggestions` and the agent chat included, and key per-workspace browser storage. Verify the "Two tabs" scenario.
- [x] 4.4 Add the switcher and the create dialog on desktop and phone, in both appearances and in Console and Humongous. Verify the switch scenario on both layouts.
- [x] 4.5 Add the palette commands. Verify with one workspace and with two.
- [x] 4.6 Update the join page, People settings and Profile (what belongs to the workspace, what to the account). Verify by joining with and without an account, and signed in as someone else.
- [x] 4.7 Add Settings → Server for the server owner. Verify it is missing for an owner of another workspace.
- [x] 4.8 Update the `accounts` delta in `team-workspaces` to match (sign-in, invites, roles, resets, deactivation), and CLAUDE.md. Verify with `openspec validate --all --strict`.
- [x] 4.9 Run `pnpm typecheck`, `pnpm test`, the database tests and the web build. Then check in the browser as two people: create a workspace, invite the other, switch, remove them.

## 5. PR C: Webhooks, Obsidian, calendar

- [x] 5.1 Accept `?workspace=` on webhooks and connector pull, and refuse an unknown one. Verify the webhook scenarios, including one external id in two workspaces.
- [x] 5.2 Add `OBSIDIAN_WORKSPACE`. Verify against a scratch vault that another workspace's issue writes no note, and that a wrong value shows an error in Settings and syncs nothing.
- [x] 5.3 Give each workspace a calendar address. Verify the old one still works and that tokens don't cross.

## 6. PR C: Claude

- [x] 6.1 Tie OAuth codes and tokens to a workspace, add the choice to the consent page and the workspace to Settings' list. Verify that a connection from before the upgrade still works without approving again.
- [ ] 6.2 Serve `/mcp/<slug>` with its own metadata. Verify with a scripted OAuth client, then try two connectors in Claude; if Claude refuses, record it and keep the choice on `/mcp`.
  - Built, and verified with a scripted client. Left: two connectors in Claude itself, which needs it deployed.
- [ ] 6.3 Add `WORKSPACE` for the local MCP server and the workspace to issue URLs. Verify a returned `url` opens the right issue.
  - Issue URLs are done for `/mcp` (6.1 would have linked to the wrong workspace). Left: `WORKSPACE`.
- [ ] 6.4 Update CLAUDE.md, the README and `.env.example`, then run `pnpm typecheck`, `pnpm test` and the database tests. Verify Claude, a webhook and a calendar app against two workspaces.

## 7. To test on the live app

PR C is on `main` as `9c2e440` (2026-12-30). None of these has been checked live yet.

- [ ] 7.1 The deploy of `9c2e440` finished on Render and the app opens.
- [ ] 7.2 The existing Claude connection, calendar subscription and webhooks still work without any change.
- [ ] 7.3 Settings in a second workspace shows Integrations, Claude and Calendar, each for that workspace.
- [ ] 7.4 Add the second workspace's Claude URL (`/mcp/<slug>`) as a second custom connector. The approval page names that workspace, with nothing to pick. If Claude refuses a second connector from the same site, note what it says here and use plain `/mcp` with the picker (this settles 6.2).
- [ ] 7.5 "List my teams" through each connector answers for its own workspace, and an issue link from the second one opens there.
- [ ] 7.6 At plain `/mcp` the approval page's workspace picker works, and its hint about the URL reads well when shown (only for apps that don't send their address; never looked at in a browser).
- [ ] 7.7 Subscribe to the second workspace's calendar address: only its due issues show, and they open there.
- [ ] 7.8 A webhook with `?workspace=<slug>` creates its issue there; an unknown one answers 404.
- [ ] 7.9 On the Mac with the vault, after updating and restarting: Settings → Integrations shows Obsidian as active for the first workspace, and `Tasks` was not refused.
- [ ] 7.10 Optional, on the Mac: `OBSIDIAN_WORKSPACE=<slug>` with a folder of its own syncs only that workspace.

The per-person features (`team-workspaces`, group 5 and 6) are on `main` as `950d2e4`:

- [ ] 7.11 That deploy finished, and your inbox, favorites, reminders, checklist and agent chats are as they were.
- [ ] 7.12 Claude and the calendar still work without reconnecting.
- [ ] 7.13 A second person who is only in a newer workspace connects their own Claude, and what it does shows as theirs.
- [ ] 7.14 Assign that person an issue: it is in their inbox, and their reply is in yours.
- [ ] 7.15 The agent chat gives a real reply, and says it isn't available to them if it runs on your Claude plan.
