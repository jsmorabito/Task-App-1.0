# Tasks

Three PRs, in order. Database tests are `*.db.test.ts` files run with `TEST_DATABASE_URL` pointing at a scratch database, never the real one.

## 1. PR 1: Accounts, data model and sessions

- [x] 1.1 Add `users` and `account_links` to `schema.ts`, `user_id` to `assignees`, rename the `owner` assignee kind to `person`, and run `pnpm db:generate`. Verify the migration on a scratch copy of a populated database: one owner user, linked to the existing owner assignee with its nickname.
- [x] 1.2 Replace every `kind === 'owner'` check in the server and web, reading `owner` in old history snapshots as a person. Until PR 2, "me" still resolves to the owner. Verify with `pnpm typecheck` and the existing assignee tests.
- [x] 1.3 Seed the owner's password from `OWNER_PASSWORD_HASH` at boot, tracking the applied value. Verify with a database test: first boot, unchanged value after an in-app password change, and a changed value.
- [x] 1.4 Put the user id and session version in the cookie, and load the active user per request. Verify in `auth.test.ts` that old-format, wrong-version, tampered and deactivated sessions are refused.
- [x] 1.5 Add `user` to the tRPC context with `adminProcedure` and `ownerProcedure`. Verify each refuses the API token and lower roles in a router test.

## 2. PR 1: People, invites and access

- [x] 2.1 Add email sign-in, the password-only case for an owner with no email, and equal work for unknown emails. Verify with route tests, including the rate limit.
- [x] 2.2 Add `services/invites.ts` and the join and reset routes (JSON only, rate limited). Verify with a database test: used, expired, revoked, taken name, existing email, and two simultaneous uses of one link.
- [x] 2.3 Add `services/users.ts`: change role, deactivate, reactivate, change password. Verify with a database test that the owner is protected and that sessions end.
- [x] 2.4 Require an admin to delete issues, projects and initiatives for good. Verify a member's request is refused and the trash still works for them.
- [x] 2.5 Make agent chats, `POST /agent/chat`, OAuth approval and connections, and the calendar URL owner-only. Verify with a test that a member is refused each one.
- [x] 2.6 Build the email login, the `/join` page, and Settings → People and Account; hide what a role can't use. Verify in the browser at desktop and phone sizes that a second person can be invited, join and see the same issues.
- [x] 2.7 Update the README (inviting, lost password) and the Auth section of CLAUDE.md. Verify by following the README on a fresh database.
- [x] 2.8 Run `pnpm typecheck` and `pnpm test`, and boot the Docker image against a copy of a one-person database. Verify the owner signs in with the same password and settings.

## 3. PR 2: Actor and attribution

- [x] 3.1 Replace the `source` argument with a required `Actor` across services, routers, the tool table, connectors and runtimes, with no behavior change. Verify no `source = 'user'` default remains and all existing tests pass.
- [x] 3.2 Add `user_id` to `issue_history`, `comments`, `project_comments` and `project_updates`, backfill the owner, and run `pnpm db:generate`. Verify on a scratch copy that webhook rows stay empty and owner, Claude, agent and Obsidian rows are filled.
- [x] 3.3 Record the person on every write, and compare the person in all four merge/erase checks in `history.ts`. Verify with a database test covering the two-person scenarios in `activity-attribution`.
- [x] 3.4 Resolve "me" from the actor; make triage rules and recurring issues assign by id; refuse deactivated people. Verify with a database test for a rule and a recurring issue assigned to a colleague.
- [x] 3.5 Let only the author or an admin delete a project comment or update. Verify with a router test.

## 4. PR 2: Identity on the web

- [x] 4.1 Return the person with activity and comments, and show "You", "Sam", "Claude (Sam)" and "Agent (Sam)" in both timelines, including the Humongous avatars. Verify in the browser as two people.
- [x] 4.2 List yourself, then people, then agents in every assignee picker and the right-click menu, sending the assignee's id. Verify assigning to a colleague from the issue page, a list row, the create dialog and the phone page.
- [x] 4.3 Let each person set their own name and picture. Verify the change appears for the other person after a refocus.
- [x] 4.4 Update CLAUDE.md (Activity history, Assignees), then run `pnpm typecheck` and `pnpm test`. Verify both pass.

## 5. PR 3: Per-person data

After `multiple-workspaces`: "per person" below means per person in each workspace, and new procedures and tools get a case in its isolation test.

- [ ] 5.1 Add `issue_subscriptions` and `user_id` on inbox marks, reminders, favorites and folders, the checklist, agent chats, OAuth codes and OAuth tokens. Backfill the owner, subscribe them to every issue, and run `pnpm db:generate`. Verify on a scratch copy that the owner's inbox is the same before and after.
- [ ] 5.2 Subscribe on create, assign and comment, and add subscribe and unsubscribe. Verify with a database test that an explicit unsubscribe survives a later assignment.
- [ ] 5.3 Rewrite `listInbox` and its marks per person. Verify with a database test for every `personal-inbox` scenario.
- [ ] 5.4 Scope reminders, favorites, folders and the checklist to the person, on the web and in tools. Verify with two-person database tests, including an id that belongs to someone else.
- [ ] 5.5 Scope agent chats to the person, including `createChat` with an id that is taken. Verify that sending to another person's chat returns 404 and stores nothing.
- [ ] 5.6 Tie OAuth codes and tokens to the approver, refuse deactivated people on use and refresh, and disconnect only one's own tokens. Verify with a database test of two people using one client.
- [ ] 5.7 Limit `claude-code` to the server owner for chat and new triage suggestions, and hide raw model errors from members. Verify with the mock model that no call is made for a member.
- [ ] 5.8 Give each person a calendar URL. Verify that the owner's old URL still works and a deactivated person's returns 404.
- [ ] 5.9 Take `serverOwnerProcedure` off everything except `apiAccess` and the server owner's own controls. Verify with a search, and that the tests from 2.5 now check for per-person access.

## 6. PR 3: Web and finish

- [ ] 6.1 Add the subscribe control to the desktop and phone issue pages, and name the person in inbox rows. Verify in the browser as two people.
- [ ] 6.2 Clear cached data and open agent chats when a different person signs in on the same browser. Verify that nothing of the first person's appears.
- [ ] 6.3 Update CLAUDE.md, the README and the context in `openspec/config.yaml`, which all say single-user. Verify by searching for "single user" and "single owner".
- [ ] 6.4 Run `pnpm typecheck` and `pnpm test`, then check the whole path in the browser: invite a colleague, assign them an issue, see it in their inbox, get a reply, deactivate them. Verify each step as both people.
