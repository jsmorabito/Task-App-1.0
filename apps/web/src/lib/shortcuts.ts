/**
 * Bare-key shortcuts must not fire while the user is typing, and must not reach through a dialog
 * or popover: Radix traps focus inside those, so the key press can land on a button in the dialog
 * while whatever is behind it is still listening. Popover content has `role="dialog"` too; an open
 * menu ("…", right-click) takes its own keys (arrows, typeahead).
 *
 * Every bare-key shortcut (`useShortcut`, `useListNavigation`) goes through this.
 */
export function shortcutsSuspended(target: EventTarget | null): boolean {
  return inTextField(target) || overlayOpen();
}

export const inTextField = (target: EventTarget | null) =>
  !!(target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable="true"]');

export const overlayOpen = () =>
  document.querySelector('[role="dialog"][data-state="open"], [role="menu"][data-state="open"]') !==
  null;

/**
 * The Cmd/Ctrl+Enter chord used to submit a form from inside a text field (`CreateIssueDialog`,
 * `CreateProjectDialog`, `ProjectActivity`'s composer). Takes the key/modifier shape both React's
 * synthetic `KeyboardEvent` and the native DOM one share, since some of those call sites get a
 * native event (from `MarkdownEditor`'s `onKeyDown`) and some get React's.
 */
export function isSubmitChord(e: { key: string; metaKey: boolean; ctrlKey: boolean }): boolean {
  return e.key === 'Enter' && (e.metaKey || e.ctrlKey);
}

/**
 * A binding, written like Linear's sheet reads: chords are `+`-joined (`mod+shift+m`), a sequence
 * is chords separated by a space (`g i` = "G then I"). `mod` is ⌘ on Apple devices and Ctrl
 * elsewhere; `ctrl` is Ctrl everywhere (Linear's Ctrl+L, which ⌘L would steal from the address bar).
 * Key names: a character, or `enter`, `esc`, `backspace`, `up`, `down`, `left`, `right`, `tab`.
 */
export type Binding = string;

/** One row of the shortcuts sheet, and what `useShortcut` binds: alternatives, any one works. */
export type Shortcut = { label: string; keys: Binding[]; keywords?: string[] };

const s = (label: string, ...keys: Binding[]): Shortcut => ({ label, keys });

/**
 * Every shortcut in the app, after Linear's. The `?` sheet renders these groups, and the bindings
 * that go through `useShortcut` read their keys from here, so the two can't drift. A few are bound
 * elsewhere and only listed: `useListNavigation.ts` (lists, board, inbox moves), the inbox's E / U,
 * the toast's ⌘⌥O (`IssueCreatedToast.tsx`), the forms' ⌘Enter and `lib/markdown/keymap.ts`; when
 * you change one of those, change it here too.
 */
export const SHORTCUTS = {
  // General
  palette: s('Open command menu', 'mod+k'),
  agent: s('Open agent chat', 'mod+j'),
  submit: s('Save or submit', 'mod+enter'),
  sendComment: s('Send comment', 'mod+enter'),
  back: s('Back', 'esc'),
  search: s('Open search', '/'),
  shortcuts: s('View keyboard shortcuts', 'mod+/', '?'),
  logout: s('Log out', 'alt+shift+q'),

  // Navigation
  toggleSidebar: s('Toggle left sidebar', '[', 'mod+\\'),
  openIssue: s('Open issue', 'o i'),
  openParent: s('Open parent issue', 'mod+shift+up'),
  openSubIssue: s('Open sub-issue', 'mod+shift+down'),
  goToTeam: s('Go to team', 'ctrl+shift+1-9'),
  goInbox: s('Go to inbox', 'g i'),
  goTriage: s('Go to triage', 'g t'),
  goMyIssues: s('Go to my issues', 'g m'),
  goAllIssues: s('Go to all issues', 'g e'),
  goUpcoming: s('Go to upcoming', 'g u'),
  goProjects: s('Go to projects', 'g p'),
  goInitiatives: s('Go to initiatives', 'g n'),
  goSettings: s('Go to settings', 'g s'),
  goTrash: s('Open trash', 'g x'),
  openFavorite: s('Open a favorite', 'o f'),
  openProject: s('Open a project', 'o p'),
  openTeam: s('Open a team', 'o t'),
  openInitiative: s('Open initiative', 'o n'),
  openToastLink: s('Open link from last toast', 'mod+alt+o'),
  dismissToasts: s('Dismiss all toasts', 'mod+alt+x'),
  copyPageUrl: s('Copy page URL', 'mod+shift+c'),

  // Issues
  newIssue: s('New issue', 'c'),
  changeLabels: s('Change labels', 'l'),
  changeStatus: s('Change issue status', 's'),
  changePriority: s('Change priority', 'p'),
  assign: s('Assign to…', 'a'),
  setDueDate: s('Set due date', 'shift+d'),
  removeDueDate: s('Remove due date', 'mod+shift+d'),
  rename: s('Rename', 'shift+r'),
  focusDescription: s('Focus issue description input', 'ctrl+shift+i'),
  favorite: s('Mark as favorite', 'alt+f'),
  remind: s('Remind about issue', 'shift+h'),
  subscribe: s('Subscribe to issue', 'shift+s'),
  moveToTeam: s('Move to another team', 'mod+shift+m'),
  deleteIssue: s('Delete issue', 'mod+backspace'),
  restoreIssue: s('Restore issue', '#'),
  addLink: s('Link any URL to issue…', 'ctrl+l'),
  markBlockedBy: s('Mark as blocked', 'm b'),
  markBlocking: s('Mark as blocking', 'm x'),
  markRelated: s('Reference related issue', 'm r'),
  markDuplicate: s('Mark as duplicate', 'm m'),
  copyId: s('Copy issue id', 'mod+.'),
  copyBranch: s('Copy git branch name', 'mod+shift+.'),
  copyUrl: s('Copy issue URL', 'mod+shift+,'),
  copyTitle: s('Copy issue title', "mod+shift+'"),
  copyMarkdown: s('Copy everything as Markdown', 'mod+alt+c'),
  addToProject: s('Add to project', 'shift+p'),
  addToMilestone: s('Add to project milestone', 'shift+m'),
  commentOnIssue: s('Comment on issue', 'ctrl+m'),

  // Inbox
  inboxArchive: s('Delete notification', 'e', 'backspace'),
  inboxArchiveRead: s('Delete all read notifications', 'shift+backspace'),
  inboxToggleRead: s('Mark as read/unread', 'u'),
  inboxAllRead: s('Mark all as read', 'alt+u'),

  // Triage (on a Triage page's selected row, or an issue in triage)
  triageAccept: s('Accept', '1'),
  triageDecline: s('Decline', '2'),
  triageDuplicate: s('Mark as duplicate', '3'),
  triageSnooze: s('Snooze', 'h'),
  triageRoute: s('Route to team', 'r'),

  // Projects
  newProject: s('New project', 'n p'),
  projectStatus: s('Change project status', 'p s'),
  projectInitiatives: s('Change project initiatives', 'p n'),
  startDate: s('Set start date', 'ctrl+alt+s'),
  targetDate: s('Set target date', 'ctrl+alt+d'),
  projectFavorite: s('Mark as favorite', 'alt+f'),
  projectActivity: s('Open project updates & activity', 'mod+u'),
  projectUpdate: s('Write new project update', 'mod+shift+u'),
  copyProjectId: s('Copy project ID', 'mod+.'),
  copyProjectUrl: s('Copy project URL', 'mod+shift+,'),
  copyProjectTitle: s('Copy project title', "mod+shift+'"),

  // Initiatives
  initiativeStart: s('Set start date', 'ctrl+alt+s'),
  initiativeTarget: s('Set target date', 'ctrl+alt+d'),
  initiativeFavorite: s('Mark as favorite', 'alt+f'),
  copyInitiativeId: s('Copy initiative ID', 'mod+.'),
  copyInitiativeUrl: s('Copy initiative URL', 'mod+shift+,'),
  copyInitiativeTitle: s('Copy initiative title', "mod+shift+'"),
} satisfies Record<string, Shortcut>;

const S = SHORTCUTS;

/** What the `?` sheet lists, in Linear's order, then the views and editors Linear doesn't have. */
export const SHORTCUT_GROUPS: { title: string; shortcuts: Shortcut[] }[] = [
  {
    title: 'General',
    shortcuts: [
      S.palette,
      S.agent,
      S.submit,
      S.sendComment,
      S.back,
      S.search,
      S.shortcuts,
      S.logout,
    ],
  },
  {
    title: 'Navigation',
    shortcuts: [
      S.toggleSidebar,
      S.openIssue,
      S.openParent,
      S.openSubIssue,
      S.goToTeam,
      S.goInbox,
      S.goTriage,
      S.goMyIssues,
      S.goAllIssues,
      S.goUpcoming,
      S.goProjects,
      S.goInitiatives,
      S.goSettings,
      S.goTrash,
      S.openFavorite,
      S.openProject,
      S.openTeam,
      S.openInitiative,
      S.openToastLink,
      S.dismissToasts,
      S.copyPageUrl,
    ],
  },
  {
    title: 'Issues',
    shortcuts: [
      S.newIssue,
      S.changeLabels,
      S.changeStatus,
      S.changePriority,
      S.assign,
      S.setDueDate,
      S.removeDueDate,
      S.rename,
      S.focusDescription,
      S.favorite,
      S.remind,
      S.subscribe,
      S.moveToTeam,
      S.deleteIssue,
      S.restoreIssue,
      S.addLink,
      S.markBlockedBy,
      S.markBlocking,
      S.markRelated,
      S.markDuplicate,
      S.copyId,
      S.copyBranch,
      S.copyUrl,
      S.copyTitle,
      S.copyMarkdown,
      S.addToProject,
      S.addToMilestone,
      S.commentOnIssue,
    ],
  },
  {
    title: 'Triage',
    shortcuts: [S.triageAccept, S.triageDecline, S.triageDuplicate, S.triageSnooze, S.triageRoute],
  },
  {
    title: 'Projects',
    shortcuts: [
      S.newProject,
      S.projectStatus,
      S.projectInitiatives,
      S.startDate,
      S.targetDate,
      S.projectFavorite,
      S.projectActivity,
      S.projectUpdate,
      S.copyProjectId,
      S.copyProjectUrl,
      S.copyProjectTitle,
    ],
  },
  {
    title: 'Initiatives',
    shortcuts: [
      S.initiativeStart,
      S.initiativeTarget,
      S.initiativeFavorite,
      S.copyInitiativeId,
      S.copyInitiativeUrl,
      S.copyInitiativeTitle,
    ],
  },
  {
    title: 'List / Board',
    shortcuts: [
      s('Open focused item', 'enter', 'o'),
      s('Clear selection', 'esc'),
      s('Move up', 'up', 'k'),
      s('Move down', 'down', 'j'),
      s('Move right', 'right', 'l'),
      s('Move left', 'left', 'h'),
    ],
  },
  {
    title: 'Inbox',
    shortcuts: [
      S.inboxArchive,
      S.inboxArchiveRead,
      S.inboxToggleRead,
      S.inboxAllRead,
      s('Close the preview', 'esc'),
    ],
  },
  {
    title: 'Editor',
    shortcuts: [
      s('Bold', 'mod+b'),
      s('Italic', 'mod+i'),
      s('Strikethrough', 'mod+shift+x'),
      s('Inline code', 'mod+e'),
      s('Turn text into link', 'mod+k'),
      s('Blockquote', 'alt+shift+.'),
      s('Checklist', 'mod+shift+7'),
      s('Bulleted list', 'mod+shift+8'),
      s('Numbered list', 'mod+shift+9'),
      s('Indent / outdent a list item', 'tab', 'shift+tab'),
      s('Undo', 'mod+z'),
      s('Redo', 'mod+shift+z'),
    ],
  },
];
