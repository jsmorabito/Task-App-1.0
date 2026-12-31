import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { routePath, workspaceKey } from './workspace';

export type Tab = { id: string; path: string; title: string; locationKey?: string };

type StoredState = { tabs: Tab[]; activeId: string };

export const TABS_KEY = workspaceKey('task-app.tabs');

/** A malformed percent-encoding (a bad deep link) must not crash the whole app over a tab title. */
function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** Falls back to the URL until a page supplies a real title via `useTabTitle`. */
function defaultTitle(path: string): string {
  const pathname = path.split('?')[0];
  if (pathname === '/') return 'All issues';
  if (pathname === '/inbox' || pathname.startsWith('/inbox/')) return 'Inbox';
  if (pathname === '/triage' || pathname.startsWith('/triage/')) return 'Triage';
  if (pathname === '/week') return 'Week';
  if (pathname === '/upcoming' || pathname.startsWith('/upcoming/')) return 'Upcoming';
  if (pathname === '/projects') return 'Projects';
  if (pathname === '/projects/next') return 'Next actions';
  if (pathname === '/checklist') return 'Checklist';
  if (pathname === '/teams') return 'Teams';
  if (pathname === '/settings/labels') return 'Labels';
  if (pathname === '/settings' || pathname.startsWith('/settings/')) return 'Settings';
  if (pathname === '/my-issues' || pathname.startsWith('/my-issues/')) return 'Issues';
  if (pathname === '/initiatives') return 'Initiatives';
  if (pathname === '/trash') return 'Trash';
  const teamWeek = pathname.match(/^\/team\/([^/]+)\/week$/);
  if (teamWeek) return `${safeDecodeURIComponent(teamWeek[1])} week`;
  const teamTriage = pathname.match(/^\/team\/([^/]+)\/triage(\/|$)/);
  if (teamTriage) return `${safeDecodeURIComponent(teamTriage[1])} triage`;
  const teamSettings = pathname.match(/^\/team\/([^/]+)\/settings$/);
  if (teamSettings) return `${safeDecodeURIComponent(teamSettings[1])} settings`;
  const team = pathname.match(/^\/team\/([^/]+)$/);
  if (team) return `${safeDecodeURIComponent(team[1])} issues`;
  const issue = pathname.match(/^\/issue\/([^/]+)$/);
  if (issue) return safeDecodeURIComponent(issue[1]);
  if (pathname.startsWith('/project/')) return 'Project';
  return 'Tasker';
}

function currentPath() {
  return (routePath(window.location.pathname) ?? '/') + window.location.search;
}

function loadStored(): StoredState | null {
  try {
    const raw = localStorage.getItem(TABS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed?.tabs) || parsed.tabs.length === 0) return null;
    const tabs: Tab[] = parsed.tabs
      .filter((t: unknown): t is Tab => {
        const tab = t as Partial<Tab>;
        return typeof tab?.id === 'string' && typeof tab?.path === 'string';
      })
      .map((t: Tab) => ({
        id: t.id,
        path: t.path,
        title: typeof t.title === 'string' ? t.title : t.path,
      }));
    if (tabs.length === 0) return null;
    const activeId = tabs.some((t) => t.id === parsed.activeId) ? parsed.activeId : tabs[0].id;
    return { tabs, activeId };
  } catch {
    return null;
  }
}

function saveStored(state: StoredState) {
  try {
    // `locationKey` is only meaningful within this browser session's in-memory history — never
    // persist it, so a reload always starts each tab's scroll/selection memory fresh instead of
    // matching against keys that no longer mean anything.
    const tabs = state.tabs.map(({ id, path, title }) => ({ id, path, title }));
    localStorage.setItem(TABS_KEY, JSON.stringify({ tabs, activeId: state.activeId }));
  } catch {
    // private browsing / quota exceeded — tabs just won't survive a reload
  }
}

type TabsContextValue = {
  tabs: Tab[];
  activeId: string;
  activateTab: (id: string) => void;
  closeTab: (id: string) => void;
  openTab: (path: string, opts?: { background?: boolean }) => void;
  setTabTitle: (path: string, title: string) => void;
};

const TabsContext = createContext<TabsContextValue | null>(null);

export function TabsProvider({ children }: { children: ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [state, setState] = useState<StoredState>(() => {
    const stored = loadStored();
    const path = currentPath();
    if (stored) {
      // Prefer the tab that was actually active before reload (disambiguates two tabs open on
      // the same path); only fall back to "first tab at this URL" if that tab's own path doesn't
      // match what's actually being loaded (a different deep link / bookmark).
      const persistedActive = stored.tabs.find((t) => t.id === stored.activeId);
      const active =
        persistedActive?.path === path ? persistedActive : stored.tabs.find((t) => t.path === path);
      if (active) {
        return {
          tabs: stored.tabs.map((t) =>
            t.id === active.id ? { ...t, locationKey: location.key } : t,
          ),
          activeId: active.id,
        };
      }
      // A reload or a direct link landed somewhere not in the saved set — open it as a new tab.
      const tab: Tab = {
        id: crypto.randomUUID(),
        path,
        title: defaultTitle(path),
        locationKey: location.key,
      };
      return { tabs: [...stored.tabs, tab], activeId: tab.id };
    }
    const tab: Tab = {
      id: crypto.randomUUID(),
      path,
      title: defaultTitle(path),
      locationKey: location.key,
    };
    return { tabs: [tab], activeId: tab.id };
  });

  // In-tab navigation (a Link click, back/forward, a picker changing the URL, …) moves the
  // router but not our tab state — fold the new location into whichever tab is active, and
  // record the router's own `location.key` as that tab's restoration identity (see
  // `useListNavigation`'s `memoryKey`). Skipped for our own tab-switch navigations
  // (`location.state.tabSwitch`, set by `activateTab`/`closeTab` below): those intentionally
  // revisit a tab without touching anything, so the tab keeps whichever `locationKey` it already
  // had — that's what lets switching back to a tab restore its scroll position, and it's also
  // what stops a stale Back/Forward pop from a closed tab overwriting a live one (see the
  // `replace` on those navigations).
  useEffect(() => {
    const path = location.pathname + location.search;
    const isTabSwitch = (location.state as { tabSwitch?: boolean } | null)?.tabSwitch === true;
    if (isTabSwitch) return;
    setState((s) => {
      const active = s.tabs.find((t) => t.id === s.activeId);
      if (!active) return s;
      if (active.path === path && active.locationKey === location.key) return s;
      return {
        ...s,
        tabs: s.tabs.map((t) =>
          t.id === s.activeId
            ? {
                ...t,
                path,
                title: active.path === path ? t.title : defaultTitle(path),
                locationKey: location.key,
              }
            : t,
        ),
      };
    });
  }, [location.pathname, location.search, location.key, location.state]);

  useEffect(() => saveStored(state), [state]);

  // The browser's own tab, history and bookmarks say which page this is.
  const activeTitle = state.tabs.find((t) => t.id === state.activeId)?.title;
  useEffect(() => {
    document.title = activeTitle ? `${activeTitle} · Tasker` : 'Tasker';
    return () => {
      document.title = 'Tasker';
    };
  }, [activeTitle]);

  // Global click/middle-click interception needs the latest handlers without re-subscribing.
  const openTabRef = useRef<TabsContextValue['openTab']>(() => {});

  const activateTab = (id: string) => {
    const tab = state.tabs.find((t) => t.id === id);
    if (!tab || id === state.activeId) return;
    setState((s) => (s.tabs.some((t) => t.id === id) ? { ...s, activeId: id } : s));
    // `replace` so switching tabs never grows the shared browser history stack, and the
    // `tabSwitch` state flag tells the location-sync effect above to leave this tab's own
    // remembered `locationKey` alone.
    navigate(tab.path, { replace: true, state: { tabSwitch: true } });
  };

  const closeTab = (id: string) => {
    const idx = state.tabs.findIndex((t) => t.id === id);
    if (idx === -1) return;
    const remaining = state.tabs.filter((t) => t.id !== id);
    if (remaining.length === 0) {
      const tab: Tab = { id: crypto.randomUUID(), path: '/', title: 'All issues' };
      setState({ tabs: [tab], activeId: tab.id });
      if (id === state.activeId) navigate('/', { replace: true });
      return;
    }
    if (id !== state.activeId) {
      setState((s) => ({ ...s, tabs: s.tabs.filter((t) => t.id !== id) }));
      return;
    }
    const neighbor = remaining[Math.min(idx, remaining.length - 1)];
    setState((s) => ({ tabs: s.tabs.filter((t) => t.id !== id), activeId: neighbor.id }));
    navigate(neighbor.path, { replace: true, state: { tabSwitch: true } });
  };

  // A foreground tab starts with an empty `path` so the location-sync effect above treats the
  // `navigate` below as a genuine, first-time visit — capturing a real `locationKey` for it —
  // rather than a no-op tab-switch (which it would look like if `path` already matched the
  // target). A background tab has no pending navigation, so its path is set directly and its
  // `locationKey` stays unset until it's first activated.
  const openTab: TabsContextValue['openTab'] = (path, opts) => {
    const tab: Tab = opts?.background
      ? { id: crypto.randomUUID(), path, title: defaultTitle(path) }
      : { id: crypto.randomUUID(), path: '', title: defaultTitle(path) };
    setState((s) => ({
      tabs: [...s.tabs, tab],
      activeId: opts?.background ? s.activeId : tab.id,
    }));
    if (!opts?.background) navigate(path);
  };
  openTabRef.current = openTab;

  // Matched by path, not "whichever tab is active": a page's title-update effect can still be
  // mid-flight for an instant after the user has already switched the active tab away from it
  // (e.g. opening a new tab while an issue's title is loading), and it must never stamp its
  // title onto whatever tab happens to be active by then. Trade-off: two tabs deliberately opened
  // on the exact same path (e.g. Cmd+click the same issue twice) share a title update — accepted
  // since they represent the same underlying resource.
  const setTabTitle = (path: string, title: string) => {
    setState((s) => {
      if (!s.tabs.some((t) => t.path === path && t.title !== title)) return s;
      return { ...s, tabs: s.tabs.map((t) => (t.path === path ? { ...t, title } : t)) };
    });
  };

  // Cmd/Ctrl+click and middle-click on any in-app link open a new tab instead of navigating in
  // place — the same gesture a real browser tab strip honors. Shift held too (Cmd+Shift+click)
  // switches to it immediately, matching Chrome/Safari's own new-tab semantics.
  useEffect(() => {
    const internalPath = (anchor: HTMLAnchorElement): string | null => {
      if (anchor.target && anchor.target !== '_self') return null;
      if (anchor.hasAttribute('download')) return null;
      const url = new URL(anchor.href, window.location.origin);
      if (url.origin !== window.location.origin) return null;
      // Another workspace, or a page outside any: the browser's own new tab.
      const path = routePath(url.pathname);
      return path === null ? null : path + url.search;
    };
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || !(e.metaKey || e.ctrlKey)) return;
      const anchor = (e.target as HTMLElement).closest?.('a[href]') as HTMLAnchorElement | null;
      if (!anchor) return;
      const path = internalPath(anchor);
      if (!path) return;
      e.preventDefault();
      e.stopPropagation();
      openTabRef.current(path, { background: !e.shiftKey });
    };
    const onAuxClick = (e: MouseEvent) => {
      if (e.button !== 1) return;
      const anchor = (e.target as HTMLElement).closest?.('a[href]') as HTMLAnchorElement | null;
      if (!anchor) return;
      const path = internalPath(anchor);
      if (!path) return;
      e.preventDefault();
      openTabRef.current(path, { background: true });
    };
    document.addEventListener('click', onClick, true);
    document.addEventListener('auxclick', onAuxClick, true);
    return () => {
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('auxclick', onAuxClick, true);
    };
  }, []);

  return (
    <TabsContext.Provider
      value={{
        tabs: state.tabs,
        activeId: state.activeId,
        activateTab,
        closeTab,
        openTab,
        setTabTitle,
      }}
    >
      {children}
    </TabsContext.Provider>
  );
}

export function useTabs() {
  const ctx = useContext(TabsContext);
  if (!ctx) throw new Error('useTabs must be used inside TabsProvider');
  return ctx;
}

/** Lets a page override its tab's default (URL-derived) title once real data has loaded. */
export function useTabTitle(title: string | undefined) {
  const { setTabTitle } = useTabs();
  const location = useLocation();
  const path = location.pathname + location.search;
  useEffect(() => {
    if (title) setTabTitle(path, title);
  }, [title, path, setTabTitle]);
}
