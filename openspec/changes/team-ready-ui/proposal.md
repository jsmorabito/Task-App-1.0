## Why

The app was built for one person. A teammate who joins now sees seven sidebar pages, several of them about features that are off
or personal workflows, an agent that says it isn't available to them, settings that open with `.env` instructions, and no page
with their own work. It should be small and clear at first, with everything else a choice.

## What Changes

- **Customizable sidebar** (Linear's "Customize sidebar"): each page is Always show, Show when badged or Don't show, and can be
  dragged within its group (personal / workspace). Saved per person and workspace, on the server. Hidden pages are under "More".
- **A short default** for everybody but the server owner in the first workspace, who keeps every page: Checklist, Agent, Next
  actions and Initiatives start hidden, Triage shows only while something waits in it.
- **My issues** (`/my-issues`): the caller's issues, in Assigned / Created / Subscribed / Activity tabs.
- **Settings** are split into You / Workspace / Connections / Server; what only the person running the server can act on shows
  only to them.
- The agent isn't offered to people who can't use it. Empty pages say what they are for and offer the first step.

## Non-goals

- Permissions: hiding is a preference, never access control. Every page keeps working by address, shortcut and palette.
- A board layout for My issues, saved views, badge styles, an admin-set default sidebar.

## Impact

- Web UI and tRPC (`sidebar.get`, `sidebar.save`, `sidebar.reset`, `issue.mine`). MCP and connectors: none.
- Schema: one table, `sidebar_preferences` (migration).
