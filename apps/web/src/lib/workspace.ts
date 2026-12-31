import { baseOf, FIRST_SLUG, oldLinkTarget, slugIn, withoutBase } from './workspacePath';

// Which workspace this browser tab shows. It is in the address and never changes while the page is
// loaded: switching is a full page load, so nothing of the previous one (cached data, a streaming chat,
// module state) can stay behind.

/** The current workspace's address; null on the pages outside any (`/join`, `/connect`, `/new-workspace`, `/`). */
export const workspaceSlug = slugIn(window.location.pathname);

/** The router's `basename`: routes and `<Link>`s don't mention the workspace. */
export const basePath = baseOf(workspaceSlug);

export const isFirstWorkspace = workspaceSlug === FIRST_SLUG;

/** Sent with every request; the server acts in the first workspace without it. */
export const workspaceHeaders = (): Record<string, string> =>
  workspaceSlug === null ? {} : { 'x-workspace': workspaceSlug };

/** The full link to a page of this workspace, to copy or open elsewhere: `appUrl('/issue/TSK-12')`. */
export const appUrl = (path: string) => new URL(basePath + path, window.location.origin).href;

/** The address bar's path as the router sees it. */
export const routePath = (pathname: string) => withoutBase(pathname, basePath);

/**
 * A localStorage key for something that belongs to the workspace (open tabs, recent issues). The first
 * one keeps the plain key, so what was stored before there were several is still there.
 */
export const workspaceKey = (key: string) =>
  workspaceSlug === null || isFirstWorkspace ? key : `${key}:${workspaceSlug}`;

export function openWorkspace(slug: string, { replace = false, path = '/' } = {}) {
  const url = baseOf(slug) + path;
  if (replace) return window.location.replace(url);
  // Back may bring this page back as it was left: a form still "Creating…", an old list of workspaces.
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) window.location.reload();
  });
  window.location.assign(url);
}

const LAST_KEY = 'last-workspace';

export function rememberWorkspace() {
  try {
    if (workspaceSlug !== null) localStorage.setItem(LAST_KEY, workspaceSlug);
  } catch {
    // Unavailable (private mode): the app opens the person's oldest workspace.
  }
}

/** Where the app itself (`/`) leads: the workspace last used in this browser, else their oldest. */
export function homeWorkspace(theirs: { slug: string }[]): string | undefined {
  let last: string | null = null;
  try {
    last = localStorage.getItem(LAST_KEY);
  } catch {
    // as above
  }
  return (theirs.find((w) => w.slug === last) ?? theirs[0])?.slug;
}

/** Sends a link from before there were workspaces to the first one. True when it is leaving the page. */
export function redirectOldLink(): boolean {
  const { pathname, search, hash } = window.location;
  const target = oldLinkTarget(pathname);
  if (target === null) return false;
  window.location.replace(target + search + hash);
  return true;
}
