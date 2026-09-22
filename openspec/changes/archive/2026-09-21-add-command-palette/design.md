# Design

## Context

See `proposal.md` for the why and the scope, and `specs/command-palette/spec.md` for the behavior.

What the web app looks like today (`apps/web/src`):

- `routes/Layout.tsx` wraps every signed-in route. It already owns the `creating` state that shows
  `CreateIssueDialog`, reads `teamKey` from the URL, loads `team.list`, and registers the bare-key `C` hotkey.
- `lib/useHotkey.ts` fires on an unmodified key and ignores key presses whose target is an input, textarea,
  select or contenteditable. It deliberately skips anything with Cmd/Ctrl, so it cannot express Cmd+K.
- `CreateIssueDialog` is a plain fixed overlay (`z-50`) that closes on a window-level Escape listener.
- `lib/theme.ts` is an external store: `setThemePreference()`, `useThemePreference()`, `useResolvedTheme()`.
- `issue.list` accepts `teamKey`, `query` (title substring) and `limit` (max 500, default 200), newest first.
  Identifiers can be used anywhere an issue ref is accepted, so `/issue/TSK-812` resolves.
- Routes: `/`, `/week`, `/team/:teamKey`, `/team/:teamKey/week`, `/issue/:ref`, `/settings`. There is no
  Inbox page.
- Colors are theme tokens (`bg-panel`, `text-muted`, `bg-raised`, `border-border`, `text-accent`, …). No
  hard-coded colors.

## Goals / Non-Goals

**Goals**

- Web-only change; no new server code, procedures or schema.
- The palette is one self-contained component plus one small hotkey hook, mounted once in `Layout`.
- Commands are plain data (id, label, group, keywords, run) so adding a command later, such as when cycles
  arrive, is one entry.

**Non-Goals**

- A generic plugin/registry system for commands. A local array is enough for a single-user app.
- Changing `useHotkey`'s semantics for existing callers.

## Decisions

### 1. Use `cmdk`'s `Command` inside Radix `Dialog`, not hand-built and not `Command.Dialog`

`cmdk` provides the list, arrow-key navigation, default highlight, grouping and an empty state. The overlay is
Radix Dialog (`@radix-ui/react-dialog`, added as a direct dependency; `cmdk` already pulls it in), which gives
a focus trap, Escape handling, scroll locking and `role="dialog"` semantics. The alternatives:

- _Hand-built overlay like `CreateIssueDialog`_: no new dependency, but it means reimplementing list
  navigation and focus handling. Rejected: the palette is precisely where those details matter.
- _`cmdk`'s `Command.Dialog` wrapper_: it is the same Radix Dialog underneath but exposes none of its props.
  Two focus problems found in testing need `onOpenAutoFocus` / `onCloseAutoFocus` on the content, so the
  wrapper was replaced by `Dialog.Root` + `Dialog.Content` around `Command`:
  1. Radix returns focus on close to a `Dialog.Trigger`. The palette has none (it opens from a hotkey), so
     focus fell to `<body>`. The palette records `document.activeElement` in `onOpenAutoFocus` and restores
     it itself on close.
  2. "Create issue" opens `CreateIssueDialog`, whose title field autofocuses. While the palette is still
     mounted its focus trap pulls focus straight back, so the dialog opened with nothing focused. A command
     flagged `opensDialog` therefore does not run immediately: it is stored and run from `onCloseAutoFocus`,
     which fires once the trap has been released.

The palette is styled entirely through `className` and `[cmdk-*]` attributes with the theme tokens; no CSS
file from either library is needed.

### 2. State lives in `Layout`; the palette is a controlled component

`Layout` holds `paletteOpen` and renders `<CommandPalette open onOpenChange onCreateIssue />`. Reasons: the
sidebar "Search" button and the keyboard shortcut both need to open it, and "not while the create dialog is
open" is a rule between two things `Layout` already owns (`creating` and `paletteOpen`). The palette gets
`onCreateIssue` as a callback rather than importing the dialog, so the team scoping stays where it already
is: `Layout` passes its `teamKey` to `CreateIssueDialog`.

### 3. A separate `useModHotkey` for Cmd/Ctrl+K

A new hook in `lib/` listens on `window` for `keydown` where `(e.metaKey || e.ctrlKey) && e.key === 'k'`
(case-insensitive, no alt/shift), calls `preventDefault()`, and invokes the handler. Unlike `useHotkey` it
does **not** skip focused fields, because the shortcut has a modifier and is expected to work from a textarea.
Both Cmd and Ctrl are accepted on every platform: simpler than sniffing the OS, and harmless. The platform is
sniffed only to choose the label shown on the button (⌘K vs Ctrl K), with a safe default of "Ctrl K".

Alternative: extend `useHotkey` with an options object. Rejected: it would give one hook two opposite
policies about focused fields.

The hook takes an `enabled` flag, and `Layout` passes `!creating`. While disabled it does nothing, not even
`preventDefault()`, so the palette never stacks on the create dialog (both would otherwise listen for Escape
on `window`) and the browser's default runs there.

### 4. Issue data: one lazy, client-side list

The palette calls `issue.list({ limit: 500 })` with `enabled: open`, so nothing is fetched until first use,
then it reads from the React Query cache (existing `staleTime` of 10s applies, and refetch on reopen keeps it
fresh; issue mutations already invalidate `issue.*`). Each issue row's `value` is `"<IDENTIFIER> <title>"`,
and matching uses a custom `filter` (see decision 5), not `cmdk`'s default fuzzy scoring.

Issue rows are rendered only when the search text is non-empty (spec: empty palette shows commands only). The
palette owns the `search` state for this and resets it on close.

Alternatives:

- _Server-side search per keystroke via the existing `query` filter_: exact for large backlogs, but it only
  matches titles (not identifiers), needs debouncing and a loading state on every keystroke, and adds request
  traffic for no benefit at this scale. Rejected for now; it is the escape hatch if 500 ever stops being
  enough.
- _A new `issue.search` procedure_: violates "no server changes" and is not justified yet.

**Identifier escape hatch:** if the trimmed query looks like an identifier (`/^[a-z][a-z0-9]*-\d+$/i`) and no
loaded issue has that identifier, the palette adds a "Go to <ID>" item that navigates to
`/issue/<ID uppercased>`. This covers issues older than the 500 loaded and costs one regex. The issue page
already handles an unknown ref.

### 5. Commands are data, built from `team.list`

A `useMemo` builds `{ id, label, group, keywords, icon, run }[]` for three groups: **Navigation** (All issues,
Week board, Settings, then `<Team name> issues` and `<Team name> week board` for each team), **Actions**
(Create issue), **Theme** (Light, Dark, System). Team entries are labelled `<Team name> issues` / `<Team name> week board`, show the key
as a right-aligned hint, and carry it as a keyword so they are searchable by key.

`cmdk`'s default scoring is fuzzy (any string containing the query's letters in order matches), which was
too loose in testing: "sett" also listed "Tasks issues" and "Create issue", and "tsk-99" ranked TSK-191 above
TSK-99. The palette passes its own `filter` that ranks in tiers and treats everything else as no match: exact
issue identifier, identifier prefix, label prefix, the query anywhere in the label/title/keywords, then every
whitespace-separated word of the query appearing somewhere. This trades typo/abbreviation tolerance for
predictable results, which is what the spec's scenarios ask for.

Selecting a command closes the palette and then performs the effect (`navigate()`, `setThemePreference()`).
The exception is a command flagged `opensDialog` (Create issue), which is deferred until the palette has fully
closed (decision 1), so the create dialog never mounts under an open palette. The current theme entry shows a
check mark, from `useThemePreference()`.

### 6. Where the pieces go

```
apps/web/src/
  components/CommandPalette.tsx   palette UI, commands, issue results
  lib/useModHotkey.ts             Cmd/Ctrl+K hook
  routes/Layout.tsx               paletteOpen state, mounts palette, sidebar Search button
```

`CommandPalette` imports `StatusIcon` from `components/Icons` and `useTRPC` from `lib/trpc`; it must keep the
`AppRouter` import type-only, as everywhere in `apps/web`.

## Risks / Trade-offs

- **Issues beyond the 500 most recent are not searchable by title** → identifier escape hatch covers the
  common "jump to TSK-812" case; server-side `query` is the documented next step. Fine for a single-user app.
- **No fuzzy matching** ("qrep" will not find "quarterly report") → deliberate; substring and multi-word
  matching is predictable and covered by the spec. A fuzzy tier could be added below the others later.
- **Cmd+K is claimed globally** → intended; it is `preventDefault`ed only when the palette can actually open
  (not while the create dialog is open, where the browser default runs).
- **Radix Dialog + a window-level Escape listener in `CreateIssueDialog`** → not an issue as long as the two
  are never open together, which the `creating` guard ensures.
- **Focus handling depends on Radix's `onOpenAutoFocus`/`onCloseAutoFocus` semantics** → covered by manual
  checks (focus returns to the previous field; the create dialog opens with its title focused); revisit if
  Radix is upgraded.
- **Adding a dependency mid-session makes Vite re-optimize and can log a transient "Invalid hook call"** → a
  full reload clears it; a cold start showed no errors.
- **Extra bundle weight** (`cmdk` + Radix Dialog) → acceptable for a local-first app; not lazy-loaded.

## Migration Plan

Additive and web-only. No data migration. Rollback is reverting the commit; nothing persists beyond the
existing theme key that the theme commands already use.

## Open Questions

- Should typing `>`-style prefixes scope the palette to commands only, as some editors do? Deferrable: it
  would not change the specs or the task breakdown.
