import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';

const KEY = 'sidebar-width';

export const SIDEBAR_MIN_WIDTH = 180;
export const SIDEBAR_MAX_WIDTH = 420;
export const SIDEBAR_DEFAULT_WIDTH = 224;

export function clampSidebarWidth(width: number): number {
  return Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, width));
}

/** The pinned sidebar's width in px, persisted across reloads. */
export function useSidebarWidth(): [number, Dispatch<SetStateAction<number>>] {
  const [width, setWidth] = useState(() => {
    try {
      const stored = Number(localStorage.getItem(KEY));
      return stored > 0 ? clampSidebarWidth(stored) : SIDEBAR_DEFAULT_WIDTH;
    } catch {
      return SIDEBAR_DEFAULT_WIDTH;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(KEY, String(width));
    } catch {
      // localStorage may be unavailable (private mode); width just won't persist.
    }
  }, [width]);

  return [width, setWidth];
}
