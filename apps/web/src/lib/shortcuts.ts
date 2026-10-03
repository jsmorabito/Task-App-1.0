/**
 * Bare-key shortcuts must not fire while the user is typing, and must not reach through a dialog
 * or popover: Radix traps focus inside those, so the key press can land on a button in the dialog
 * while whatever is behind it is still listening. Popover content has `role="dialog"` too; an open
 * menu ("…", right-click) takes its own keys (arrows, typeahead).
 *
 * Every bare-key shortcut (`useHotkey`, `useListNavigation`) goes through this.
 */
export function shortcutsSuspended(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (el?.closest('input, textarea, select, [contenteditable="true"]')) return true;
  return (
    document.querySelector(
      '[role="dialog"][data-state="open"], [role="menu"][data-state="open"]',
    ) !== null
  );
}

/**
 * The Cmd/Ctrl+Enter chord used to submit a form from inside a text field (`CreateIssueDialog`,
 * `CreateProjectDialog`, `ProjectActivity`'s composer). Takes the key/modifier shape both React's
 * synthetic `KeyboardEvent` and the native DOM one share, since some of those call sites get a
 * native event (from `MarkdownEditor`'s `onKeyDown`) and some get React's.
 */
export function isSubmitChord(e: { key: string; metaKey: boolean; ctrlKey: boolean }): boolean {
  return e.key === 'Enter' && (e.metaKey || e.ctrlKey);
}

/** One row of the shortcuts sheet: alternatives, each a chord (keys pressed together). */
export type Shortcut = { label: string; keys: string[][] };

/** "Mod" is shown as ⌘ or Ctrl, whichever this platform uses (see `modKeyLabel`). */
export const MOD = 'Mod';

/**
 * What the `?` sheet lists. The bindings themselves live in `Layout.tsx` (global) and
 * `useListNavigation.ts` (issue lists, week board, month calendar, inbox), `InboxPage.tsx` (E / U), `Reminders.tsx`
 * (⇧H), `IssueResources.tsx` (Ctrl+L), and
 * `lib/markdown/keymap.ts` (text formatting): when you change one, change it here.
 */
export const SHORTCUT_GROUPS: { title: string; shortcuts: Shortcut[] }[] = [
  {
    title: 'General',
    shortcuts: [
      { label: 'Open the command palette', keys: [[MOD, 'K']] },
      { label: 'Create an issue', keys: [['C']] },
      { label: 'Toggle the sidebar', keys: [[MOD, '\\']] },
      { label: 'Show keyboard shortcuts', keys: [['?']] },
    ],
  },
  {
    title: 'Issue list',
    shortcuts: [
      { label: 'Next issue', keys: [['J'], ['↓']] },
      { label: 'Previous issue', keys: [['K'], ['↑']] },
      { label: 'Open the issue', keys: [['Enter'], ['O']] },
      { label: 'Change status', keys: [['S']] },
      { label: 'Set priority', keys: [['P']] },
      { label: 'Clear the selection', keys: [['Esc']] },
    ],
  },
  {
    title: 'Issue',
    shortcuts: [
      { label: 'Remind me about this issue', keys: [['⇧', 'H']] },
      { label: 'Add a link', keys: [['Ctrl', 'L']] },
    ],
  },
  {
    title: 'Inbox',
    shortcuts: [
      { label: 'Next / previous notification', keys: [['J'], ['K'], ['↓'], ['↑']] },
      { label: 'Open the issue (marks it read)', keys: [['Enter'], ['O']] },
      { label: 'Mark read / unread', keys: [['U']] },
      { label: 'Archive', keys: [['E']] },
      { label: 'Close the preview', keys: [['Esc']] },
    ],
  },
  {
    title: 'Week board and month calendar',
    shortcuts: [
      { label: 'Next / previous card', keys: [['J'], ['K'], ['↓'], ['↑']] },
      { label: 'Next / previous column or day', keys: [['L'], ['H'], ['→'], ['←']] },
      { label: 'Open the issue', keys: [['Enter'], ['O']] },
      { label: 'Change status', keys: [['S']] },
      { label: 'Set priority', keys: [['P']] },
    ],
  },
  {
    title: 'Text formatting',
    shortcuts: [
      { label: 'Bold', keys: [[MOD, 'B']] },
      { label: 'Italic', keys: [[MOD, 'I']] },
      { label: 'Inline code', keys: [[MOD, 'E']] },
      { label: 'Strikethrough', keys: [[MOD, 'Shift', 'X']] },
      { label: 'Numbered list', keys: [[MOD, 'Shift', '7']] },
      { label: 'Bulleted list', keys: [[MOD, 'Shift', '8']] },
      { label: 'Checklist', keys: [[MOD, 'Shift', '9']] },
      { label: 'Indent / outdent a list item', keys: [['Tab'], ['Shift', 'Tab']] },
    ],
  },
];
