import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';

const KEY = 'sidebar-collapsed';

/** Whether the sidebar is collapsed to a hover-reveal strip, persisted across reloads. */
export function useSidebarCollapsed(): [boolean, Dispatch<SetStateAction<boolean>>] {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(KEY) === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      if (collapsed) localStorage.setItem(KEY, '1');
      else localStorage.removeItem(KEY);
    } catch {
      // localStorage may be unavailable (private mode); collapse state just won't persist.
    }
  }, [collapsed]);

  return [collapsed, setCollapsed];
}
