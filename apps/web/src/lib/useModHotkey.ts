import { useEffect } from 'react';

/** How the modifier is written on this platform: "⌘" on Apple devices, "Ctrl" elsewhere. */
export const modKeyLabel = () =>
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';

/**
 * Fire `handler` on Cmd/Ctrl + `key`. Unlike `useHotkey` this works while a text field has focus,
 * because a modified key can't be mistaken for typing. While `enabled` is false it does nothing —
 * not even preventDefault — so the browser's own shortcut still runs.
 */
export function useModHotkey(key: string, handler: () => void, enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
      if (e.key.toLowerCase() !== key) return;
      e.preventDefault();
      handler();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [key, handler, enabled]);
}
