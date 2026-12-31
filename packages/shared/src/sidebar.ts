// The sidebar's pages and how a person arranges them (Linear's "Customize sidebar"). Pure: the server
// validates against this list, the web draws from it.

export const SIDEBAR_SHOW = ['always', 'badged', 'never'] as const;
/** `badged`: only while the page has a count. */
export type SidebarShow = (typeof SIDEBAR_SHOW)[number];

export type SidebarGroup = 'personal' | 'workspace';

type Item = {
  id: string;
  group: SidebarGroup;
  /** It can carry a count, so "Show when badged" means something. */
  badge?: boolean;
  /** What someone new starts with; `always` when left out. */
  start?: SidebarShow;
};

/** Every page, in the order they start in. Triage never starts hidden: what waits there is in no list. */
const ITEMS = [
  { id: 'inbox', group: 'personal', badge: true },
  { id: 'my-issues', group: 'personal' },
  { id: 'checklist', group: 'personal', start: 'never' },
  { id: 'agent', group: 'personal', start: 'never' },
  { id: 'triage', group: 'workspace', badge: true, start: 'badged' },
  { id: 'all-issues', group: 'workspace' },
  { id: 'upcoming', group: 'workspace' },
  { id: 'projects', group: 'workspace' },
  { id: 'next-actions', group: 'workspace', start: 'never' },
  { id: 'initiatives', group: 'workspace', start: 'never' },
] as const satisfies readonly Item[];

export type SidebarItemId = (typeof ITEMS)[number]['id'];
export const SIDEBAR_ITEMS: readonly (Item & { id: SidebarItemId })[] = ITEMS;
export const SIDEBAR_ITEM_IDS = ITEMS.map((item) => item.id) as [SidebarItemId, ...SidebarItemId[]];

export type SidebarEntry = { id: SidebarItemId; show: SidebarShow };

/** What someone sees before they customize. `everything`: every page, for who built the workspace up. */
export const defaultSidebar = (everything: boolean): SidebarEntry[] =>
  SIDEBAR_ITEMS.map(({ id, start = 'always' }) => ({ id, show: everything ? 'always' : start }));

/**
 * A saved arrangement as it applies today: pages that no longer exist are dropped, and ones added since
 * it was saved come in with their default, after the page they follow in the original order.
 */
export function mergeSidebar(
  saved: readonly { id: string; show: SidebarShow }[] | null,
  everything: boolean,
): SidebarEntry[] {
  const defaults = defaultSidebar(everything);
  if (!saved) return defaults;
  const known = new Map(SIDEBAR_ITEMS.map((item) => [item.id as string, item]));
  const merged: SidebarEntry[] = [];
  for (const { id, show } of saved) {
    const item = known.get(id);
    if (!item || merged.some((entry) => entry.id === id)) continue;
    merged.push({ id: item.id, show: show === 'badged' && !item.badge ? 'always' : show });
  }
  defaults.forEach((entry, i) => {
    if (merged.some(({ id }) => id === entry.id)) return;
    const before = defaults[i - 1];
    merged.splice(before ? merged.findIndex(({ id }) => id === before.id) + 1 : 0, 0, entry);
  });
  return merged;
}

/** Whether a page has its row, given its count now. */
export const isShown = (show: SidebarShow, count: number) =>
  show === 'always' || (show === 'badged' && count > 0);
