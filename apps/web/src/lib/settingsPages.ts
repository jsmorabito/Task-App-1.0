import {
  Bot,
  Building2,
  CalendarDays,
  CircleUser,
  KeyRound,
  Palette,
  Plug,
  Repeat,
  Server,
  Sparkles,
  Split,
  Tag,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { NavIconName } from './pixelArt';

export type SettingsPageInfo = {
  id: string;
  label: string;
  icon: LucideIcon;
  pixel: NavIconName;
  /** What else someone may search for. */
  keywords: string;
  /** Who it is for, if not everyone. The server checks for itself. */
  only?: 'admin' | 'serverOwner' | 'signIn';
};

/** The pages of Settings (`/settings/<id>`), as its sidebar groups them. Teams come after these. */
export const SETTINGS_GROUPS: { title: string; pages: SettingsPageInfo[] }[] = [
  {
    title: 'You',
    pages: [
      {
        id: 'profile',
        label: 'Profile',
        icon: CircleUser,
        pixel: 'person',
        keywords: 'name picture avatar photo',
      },
      {
        id: 'account',
        label: 'Account',
        icon: KeyRound,
        pixel: 'key',
        keywords: 'email password sign out log out',
        only: 'signIn',
      },
      {
        id: 'appearance',
        label: 'Appearance',
        icon: Palette,
        pixel: 'sun',
        keywords: 'theme light dark cartoon console colors sidebar customize',
      },
    ],
  },
  {
    title: 'Workspace',
    pages: [
      {
        id: 'general',
        label: 'General',
        icon: Building2,
        pixel: 'building',
        keywords: 'workspace name rename logo picture address trash restore delete',
      },
      {
        id: 'people',
        label: 'People',
        icon: Users,
        pixel: 'people',
        keywords: 'invite members admin role team remove password reset',
        only: 'admin',
      },
    ],
  },
  {
    title: 'Issues',
    pages: [
      {
        id: 'labels',
        label: 'Labels',
        icon: Tag,
        pixel: 'tag',
        keywords: 'label groups tags colors',
      },
      {
        id: 'recurring',
        label: 'Recurring',
        icon: Repeat,
        pixel: 'loop',
        keywords: 'repeat schedule templates',
      },
      { id: 'triage', label: 'Triage', icon: Split, pixel: 'split', keywords: 'rules queue route' },
    ],
  },
  {
    title: 'Connections',
    pages: [
      {
        id: 'claude',
        label: 'Claude',
        icon: Sparkles,
        pixel: 'sparkle',
        keywords: 'ai mcp connector connect apps',
      },
      {
        id: 'agents',
        label: 'Agents',
        icon: Bot,
        pixel: 'robot',
        keywords: 'ai assign claude',
      },
      {
        id: 'calendar',
        label: 'Calendar',
        icon: CalendarDays,
        pixel: 'calendar',
        keywords: 'feed subscribe due dates google apple ics',
      },
      {
        id: 'integrations',
        label: 'Integrations',
        icon: Plug,
        pixel: 'plug',
        keywords: 'obsidian canvas plugin webhook sync api token connectors',
        only: 'serverOwner',
      },
    ],
  },
  {
    title: 'Administration',
    pages: [
      {
        id: 'server',
        label: 'Server',
        icon: Server,
        pixel: 'server',
        keywords: 'workspaces accounts suspend',
        only: 'serverOwner',
      },
    ],
  },
];

const PAGES = SETTINGS_GROUPS.flatMap((group) => group.pages);

/** The heading of a settings page. */
export const SETTINGS_TITLE = 'text-xl font-semibold tracking-tight';

/** The four tabs Settings used to have, for links and open tabs from then. */
export const OLD_SETTINGS: Record<string, string | undefined> = {
  workspace: 'general',
  connections: 'claude',
};

/** Whether a search finds something with this name and these keywords: every word, anywhere. */
export function findsSetting(query: string, label: string, keywords = '') {
  const text = `${label} ${keywords}`.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}

/** Whether a page has the settings sidebar: Settings itself and each team's settings. */
export const isSettingsPath = (pathname: string) =>
  /^\/settings(\/|$)/.test(pathname) || /^\/team\/[^/]+\/settings\/?$/.test(pathname);

/** A settings page's tab title, or undefined for another page. */
export function settingsTitle(pathname: string) {
  const id = pathname.match(/^\/settings\/([^/]+)/)?.[1];
  const page = PAGES.find((p) => p.id === id);
  if (page) return `Settings › ${page.label}`;
  return /^\/settings(\/|$)/.test(pathname) ? 'Settings' : undefined;
}
