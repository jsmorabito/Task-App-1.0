// The workspace in an address: `/w/<slug>/…`. Pure; `workspace.ts` applies it to this browser tab.

/** The workspace from before there could be several; the server's migration gave it this address. */
export const FIRST_SLUG = 'main';

/** The slug in `/w/<slug>` or `/w/<slug>/…`, or null for an address without a workspace. */
export const slugIn = (pathname: string): string | null =>
  pathname.match(/^\/w\/([^/]+)(?:\/|$)/)?.[1] ?? null;

export const baseOf = (slug: string | null) => (slug === null ? '' : `/w/${slug}`);

/** A path as the router sees it, without the workspace; null when it is outside `base`. */
export function withoutBase(pathname: string, base: string): string | null {
  if (!base) return pathname;
  if (pathname === base) return '/';
  return pathname.startsWith(`${base}/`) ? pathname.slice(base.length) : null;
}

/**
 * Where an address without a workspace leads: the first one, for links saved before there were several.
 * null for the pages that stand outside any (`/join`, `/connect`, `/new-workspace`) and for the app itself (`/`), which
 * opens the workspace last used.
 */
export function oldLinkTarget(pathname: string): string | null {
  if (slugIn(pathname) !== null) return null;
  return /^\/(join|connect|new-workspace|w)?\/?$/.test(pathname)
    ? null
    : `${baseOf(FIRST_SLUG)}${pathname}`;
}

/** An address suggested from a workspace's name: "Café & Co" → `cafe-co`. */
export const suggestSlug = (name: string) =>
  name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 40)
    .replace(/^-|-$/g, '');

/** The server's rule (services/workspaces.ts). */
export const validSlug = (slug: string) =>
  slug.length >= 2 && slug.length <= 40 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug);
