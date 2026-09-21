# Tasks

The web app has no test runner (`pnpm test` covers connectors and server only), so behavior is verified with
`pnpm typecheck` plus the running app, using the browser against `pnpm dev` (web on 3100, API on 4100).

## 1. Setup

- [x] 1.1 Add `cmdk` to `apps/web` (`pnpm --filter @task-app/web add cmdk`) and verify it appears in `apps/web/package.json` and `pnpm install` leaves no peer-dependency warning for React 19
- [x] 1.2 Add `lib/useModHotkey.ts`: a hook taking a key, a handler and an `enabled` flag, which listens for Cmd/Ctrl+key on `window`, ignores alt/shift, calls `preventDefault()` only when enabled, and does not skip focused text fields; verify `pnpm typecheck` passes

## 2. Palette component

- [x] 2.1 Create `components/CommandPalette.tsx` as a controlled dialog (`open`, `onOpenChange`, `onCreateIssue`) with a search field, "No results" state and theme-token styling for the overlay, panel, group headings and highlighted row; verify it renders with an empty list in both themes and `pnpm typecheck` passes
- [x] 2.2 Add the Navigation group (All issues, Week board, Settings, and an issue-list and week-board entry per team from `team.list`, labelled with name and key), each closing the palette and navigating; verify each route is reached from the palette and that typing "sett" leaves only Settings
- [x] 2.3 Add the Actions and Theme groups: Create issue calls `onCreateIssue`, and Light/Dark/System call `setThemePreference` and mark the current preference; verify switching to Dark persists across a reload and the check mark follows the stored preference (including System)
- [x] 2.4 Add issue search: fetch `issue.list` (limit 500) only while open, render issue rows (identifier, title, `StatusIcon`) only when the search text is non-empty, match on identifier and title, show loading and error hints without hiding commands; verify a title fragment, `tsk-12`, and a completed issue's title all find the right issue, and an empty query lists no issues
- [x] 2.5 Add the "Go to <ID>" item for a query that looks like an identifier not present in the loaded issues; verify it opens the issue page for an identifier beyond the loaded list and that no such item appears when the issue is already listed
- [x] 2.6 Reset the search text each time the palette closes, and make sure the first result is highlighted as results change; verify by typing, closing, reopening (field empty) and by pressing Enter on a fresh query

## 3. Wire into the app

- [x] 3.1 In `routes/Layout.tsx`, add `paletteOpen` state, mount `CommandPalette` (passing `onCreateIssue` that opens the existing dialog with the current `teamKey`), and register `useModHotkey('k', toggle, !creating)`; verify Cmd+K and Ctrl+K open and close it from the list, week board, an issue page and Settings, including while focus is in a text field
- [x] 3.2 Add a "Search" button to the sidebar that opens the palette and shows ⌘K on macOS and Ctrl K elsewhere, keeping the existing "Press C to create" hint; verify the button opens the palette and the label is correct for the platform
- [x] 3.3 Check the interplay with the create dialog and `C`: Create issue closes the palette then opens the dialog (team preselected on a team page), Cmd+K does nothing while the dialog is open, typing "c" in the palette does not open the dialog, and bare `C` still works when the palette is closed

## 4. Verification and docs

- [x] 4.1 Verify keyboard-only use end to end (open, type, arrow down, Enter, Escape, backdrop click) and that focus returns to the previously focused element on close; check the light and dark themes with screenshots
- [x] 4.2 Run `pnpm typecheck` and `pnpm test` and confirm both pass, and check the browser console and network for errors while using the palette
- [x] 4.3 Update `CLAUDE.md`: remove "command palette (`cmdk`)" from "Not built yet" and add a short note under the web architecture sections on where the palette lives, the Cmd/Ctrl+K hook, and that issue search is client-side over 500 issues with an identifier fallback; verify the file no longer lists it as planned
