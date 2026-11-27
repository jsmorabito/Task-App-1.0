// State of the agent chat panel (components/AgentPanel.tsx), in a module store so the sidebar,
// the palette, ⌘J and the phone menu can all open it without threading props through Layout.
import { useSyncExternalStore } from 'react';

export type AgentPanelState = {
  open: boolean;
  /** Collapsed to its header bar (desktop). */
  minimized: boolean;
  /** Taller and wider (desktop). */
  expanded: boolean;
  /** The chat shown; a fresh id = a new, empty chat (the server creates it on the first message). */
  chatId: string;
  /** Showing the chat history list instead of the chat. */
  showHistory: boolean;
};

let state: AgentPanelState = {
  open: false,
  minimized: false,
  expanded: false,
  chatId: crypto.randomUUID(),
  showHistory: false,
};
const listeners = new Set<() => void>();

function set(patch: Partial<AgentPanelState>) {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}

export const agentPanel = {
  open: () => set({ open: true, minimized: false }),
  close: () => set({ open: false }),
  toggle: () => (state.open && !state.minimized ? agentPanel.close() : agentPanel.open()),
  setMinimized: (minimized: boolean) => set({ minimized }),
  setExpanded: (expanded: boolean) => set({ expanded }),
  newChat: () => set({ chatId: crypto.randomUUID(), showHistory: false, minimized: false }),
  openChat: (chatId: string) => set({ chatId, showHistory: false, open: true, minimized: false }),
  setShowHistory: (showHistory: boolean) => set({ showHistory }),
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
