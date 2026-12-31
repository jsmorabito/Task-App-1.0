// State of the agent chat (components/AgentPanel.tsx, AgentBar.tsx), in a module store so the bottom
// bar, the sidebar, the palette, ⌘J and the phone menus share it without threading props.
//
// Like Linear: several chats can be open at once, each a tab in the bottom bar; one is shown in the
// panel. Every open chat stays mounted, so a chat keeps working while another is shown, and its tab
// says so (`busy`) or that it finished unseen (`unread`). Open tabs persist per browser.
import { useSyncExternalStore } from 'react';
import { workspaceKey } from './workspace';

export type ChatTabStatus = { busy: boolean; unread: boolean };

export type AgentPanelState = {
  /** The panel is showing (the tabs stay in the bar either way). */
  open: boolean;
  /** Taller and wider (desktop). */
  expanded: boolean;
  /** The chat shown in the panel; always one of `tabs`. A new id = a new, empty chat (the server
   * creates it on the first message). */
  chatId: string;
  /** Open chats, oldest first: the bottom bar's tabs. */
  tabs: string[];
  status: Record<string, ChatTabStatus>;
  /** Showing the chat history list instead of the chat. */
  showHistory: boolean;
};

const TABS_KEY = workspaceKey('agent-open-chats');

function readTabs(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(TABS_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

function writeTabs(tabs: string[]) {
  try {
    localStorage.setItem(TABS_KEY, JSON.stringify(tabs));
  } catch {
    // private mode / storage off: tabs just don't survive a reload
  }
}

const initialTabs = readTabs();
const fresh = crypto.randomUUID();
let state: AgentPanelState = {
  open: false,
  expanded: false,
  chatId: initialTabs.at(-1) ?? fresh,
  tabs: initialTabs.length ? initialTabs : [fresh],
  status: {},
  showHistory: false,
};
const listeners = new Set<() => void>();

function set(patch: Partial<AgentPanelState>) {
  const tabsChanged = patch.tabs && patch.tabs !== state.tabs;
  state = { ...state, ...patch };
  if (tabsChanged) writeTabs(state.tabs);
  for (const l of listeners) l();
}

const statusOf = (id: string): ChatTabStatus => state.status[id] ?? { busy: false, unread: false };

/** Show `id` in the panel: open it as a tab if it isn't one, and mark it seen. */
function show(id: string) {
  set({
    chatId: id,
    tabs: state.tabs.includes(id) ? state.tabs : [...state.tabs, id],
    status: { ...state.status, [id]: { ...statusOf(id), unread: false } },
    open: true,
    showHistory: false,
  });
}

export const agentPanel = {
  /** Somebody else signed in (`lastPerson.ts`): no chats open. */
  reset: () => {
    const next = crypto.randomUUID();
    set({ open: false, chatId: next, tabs: [next], status: {}, showHistory: false });
  },
  open: () => show(state.chatId),
  /** Hide the panel; its chats stay open as tabs (and keep working). */
  hide: () => set({ open: false }),
  toggle: () => (state.open ? agentPanel.hide() : agentPanel.open()),
  setExpanded: (expanded: boolean) => set({ expanded }),
  /** A new, empty chat (reuses an empty "New chat" tab rather than stacking them). */
  newChat: (isEmpty: (id: string) => boolean = () => false) => {
    const empty = state.tabs.find(isEmpty);
    show(empty ?? crypto.randomUUID());
  },
  openChat: (id: string) => show(id),
  /** Close a chat's tab (the chat stays in the history). The last tab closing hides the panel. */
  closeChat: (id: string) => {
    const index = state.tabs.indexOf(id);
    const tabs = state.tabs.filter((t) => t !== id);
    if (tabs.length === 0) {
      const next = crypto.randomUUID();
      set({ tabs: [next], chatId: next, open: false });
      return;
    }
    if (state.chatId !== id) return set({ tabs });
    set({ tabs, chatId: tabs[Math.min(index, tabs.length - 1)]! });
  },
  /** Drop tabs of chats that no longer exist (deleted, or from another database). */
  pruneTabs: (keep: (id: string) => boolean) => {
    const tabs = state.tabs.filter((id) => id === state.chatId || keep(id));
    if (tabs.length !== state.tabs.length) set({ tabs });
  },
  setShowHistory: (showHistory: boolean) => set({ showHistory, open: true }),
  /** A chat started or stopped working; finishing out of sight marks it unread. */
  setBusy: (id: string, busy: boolean) => {
    const was = statusOf(id);
    if (was.busy === busy) return;
    const seen = state.open && state.chatId === id && !state.showHistory;
    set({
      status: { ...state.status, [id]: { busy, unread: was.unread || (!busy && !seen) } },
    });
  },
};

export function useAgentPanel(): AgentPanelState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}
