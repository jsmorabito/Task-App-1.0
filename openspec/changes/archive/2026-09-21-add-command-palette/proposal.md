# Proposal

## Why

Getting around the app today means reaching for the mouse: the sidebar for teams and Settings, the header
toggle for List/Week, and scrolling the list to find an issue. The only keyboard shortcut is `C` (create).
A command palette (Cmd/Ctrl+K) is the Linear-style fast path: jump to any issue by identifier or title,
switch views, and run common actions without leaving the keyboard. It is also already on the "planned" list.

## What Changes

- Add a command palette overlay, opened with **Cmd+K** (macOS) / **Ctrl+K** (elsewhere), closed with Escape,
  a backdrop click, or after a command runs.
- The palette searches **issues** (by identifier such as `TSK-12` and by title) and jumps to the issue detail
  page on select.
- The palette lists **navigation** commands for the views that exist today: All issues, Week board, each
  team's list and week board, and Settings. Team-scoped entries are generated from `team.list`.
- The palette lists **actions**: create issue (opens the existing `CreateIssueDialog`, pre-scoped to the
  current team when there is one) and switch theme (Light / Dark / System, via the existing theme store).
- Add the `cmdk` dependency to `apps/web` for the list, filtering and keyboard handling. The palette is
  styled with the existing theme tokens, so it works in light and dark.
- The sidebar gains a "Search" control that opens the palette and shows the shortcut, so it is discoverable and
  usable without a keyboard shortcut (e.g. from a phone over Tailscale). The existing "Press C to create" hint
  stays.

No server, schema or MCP changes. There is no Inbox view in the app today, so none is added; the palette
navigates only to routes that exist.

### Non-goals

- Server-side or full-text search, or semantic search (embeddings are a separate planned feature). Issue
  search here is a client-side match over the issue list the app already loads.
- Searching comments, descriptions, labels, projects or connector links.
- Issue-scoped actions in the palette (change status/priority, assign, delete). It only navigates to an issue.
- User-defined commands, shortcuts customization or a command-history/"recent" ranking.
- Adding new pages (Inbox, cycles, relations) just to have something to navigate to.
- Replacing or changing the bare-key `C` shortcut.

## Capabilities

### New Capabilities

- `command-palette`: the Cmd/Ctrl+K palette: how it opens and closes, what it searches, which navigation and
  action commands it offers, and how it behaves with the other keyboard shortcuts and dialogs.

### Modified Capabilities

<!-- None: openspec/specs/ is empty, so there are no existing capabilities to modify. -->

## Impact

- **Front doors:** web UI only. The MCP server and connectors are unaffected. No new tRPC procedure: it reuses
  `team.list` and `issue.list`.
- **Schema:** unchanged; no migration.
- **Code:** `apps/web` only. A new palette component mounted in `routes/Layout.tsx` (which already owns the
  create-dialog state and the `C` hotkey), a small hotkey addition alongside `lib/useHotkey.ts`, and
  `lib/theme.ts` reused as is.
- **Dependencies:** adds `cmdk` to `apps/web`. cmdk 1.1.1 lists React 19 in its peer range; it brings in Radix Dialog as a transitive dependency.
- **Docs:** update the "Not built yet" list and add a short note under the web section of `CLAUDE.md`.
