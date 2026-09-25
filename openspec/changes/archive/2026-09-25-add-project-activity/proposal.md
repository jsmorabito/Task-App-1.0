# Proposal

## Why

A project today is a static card: name, description, status, target date, milestones, issues. There is no
place to say how it is going. Linear solves this with a per-project Activity feed where the owner (or
Claude over MCP) posts comments and periodic **project updates** — a health call ("On track") plus a note and
a progress delta — so the history of the project reads as a log. This is the piece that makes a project
page useful over weeks, and it gives Claude somewhere to write a status summary.

## What Changes

- New **Activity** tab on the project page: a composer with two modes, **Comment** and **Update**, above a
  newest-first feed grouped by month.
- **Comment**: free text, posted by the owner (`user`) or Claude (`mcp`). Deletable.
- **Update**: a health (On track / At risk / Off track), a body, and an automatic **progress snapshot** — the
  percent of the project's non-canceled issues that are completed at post time. The feed shows
  "Progress since <previous update's date> 47% → 62%"; the composer shows the same preview live, plus the
  target-date state ("Due today", "Due in 3 days", "2 days overdue") when the project has a target date.
  Deletable.
- The project page becomes three URL-routed tabs — **Overview** (`/project/:id`: description, milestones),
  **Activity** (`/project/:id/activity`), **Issues** (`/project/:id/issues`) — on desktop and phone. The
  properties sidebar (status, target date, delete) stays on every tab on desktop.
- MCP tools so Claude can read the feed, add a comment, and post an update.
- Schema: two new tables, `project_updates` and `project_comments`, and a Drizzle migration.

## Capabilities

### New Capabilities

- `project-activity`: comments and health/progress updates on a project, the merged feed, the progress
  snapshot rules, and the MCP tools for them.

### Modified Capabilities

- `projects`: "Projects are reachable from the web UI" — the single project page becomes Overview / Activity /
  Issues tabs, with the issues on their own tab.

## Impact

- **Front doors:** web UI (project page, new tabs + Activity), MCP (three tools). Connectors are not
  affected. tRPC gains a `projectActivity` router; nothing unauthenticated.
- **Schema changes:** yes — `project_updates`, `project_comments`, plus a `project_health` enum
  (`apps/server/src/db/schema.ts`, migration via `pnpm db:generate`).
- **Server:** new `services/project-activity.ts`, inputs in `services/schemas.ts`, router in
  `trpc/routers/`, tools in `mcp-tools.ts`.
- **Web:** `App.tsx` nested routes, `ProjectDetailPage.tsx` split into tab views, new
  `ProjectActivity` component and health icon; `lib/dates.ts` gains a "due in N days" helper.
- **Docs:** CLAUDE.md gets an "Project activity" section; the `projects` spec is updated on archive.

## Non-goals

- Editing a posted comment or update (delete and repost instead).
- Replies / threads, reactions, @-mentions, attachments, and the "Write with Agent" button.
- Rendering Markdown in bodies (shown as plain text with line breaks, like issue comments).
- Project activity in the Inbox, notifications, or a project-level "subscribe" bell.
- Automatic project updates on a schedule, or Slack posting.
- A project-property change log (status/date/milestone changes in the feed) — comments and updates only.
- Pagination beyond a fixed most-recent window (see design).
