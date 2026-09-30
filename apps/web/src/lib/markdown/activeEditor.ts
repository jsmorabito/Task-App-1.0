import type { Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { useSyncExternalStore } from 'react';

/**
 * Where an editor's formatting toolbar goes on a phone: `floating` = the app-wide bar above the
 * keyboard (`FloatingMarkdownToolbar`, mounted by `Layout`); `inline` = the page renders its own
 * `MarkdownToolbar` (the create sheet: a dialog, where anything outside it can't be tapped).
 */
export type ToolbarPlacement = 'floating' | 'inline';

export type ActiveEditor = {
  view: EditorView;
  placement: ToolbarPlacement;
  /** Bumped on every selection/document change, so the toolbar re-renders its pressed states. */
  version: number;
};

let active: ActiveEditor | null = null;
let clearTimer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

function set(next: ActiveEditor | null) {
  active = next;
  for (const l of listeners) l();
}

/**
 * Registers the view with the toolbar while it has focus. Clearing on blur is delayed: if a tap
 * on a toolbar button does take focus (it shouldn't — they cancel `mousedown`), the bar must
 * still be there for the `click` that follows, which then hands focus back to the editor.
 */
export function trackActiveEditor(placement: ToolbarPlacement): Extension {
  return [
    EditorView.domEventHandlers({
      focus: (_e, view) => {
        clearTimeout(clearTimer);
        set({ view, placement, version: 0 });
      },
      blur: (_e, view) => {
        clearTimeout(clearTimer);
        clearTimer = setTimeout(() => {
          if (active?.view === view && !view.hasFocus) set(null);
        }, 300);
      },
    }),
    EditorView.updateListener.of((u) => {
      if (active?.view === u.view && (u.selectionSet || u.docChanged)) {
        set({ ...active, version: active.version + 1 });
      }
    }),
  ];
}

/** Called when a view is destroyed, so the toolbar never holds a dead one. */
export function forgetEditor(view: EditorView) {
  if (active?.view === view) set(null);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useActiveEditor() {
  return useSyncExternalStore(subscribe, () => active);
}
