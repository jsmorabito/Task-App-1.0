import { useEffect } from 'react';
import { shortcutsSuspended } from './shortcuts';

/** Fire `handler` on a bare key press, unless the user is typing or a dialog is open. */
export function useHotkey(key: string, handler: () => void) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // Already handled, e.g. the Escape that Radix used to close a popover or dialog.
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.key !== key) return;
      if (shortcutsSuspended(e.target)) return;
      e.preventDefault();
      handler();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [key, handler]);
}
