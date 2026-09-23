import { useSyncExternalStore } from 'react';

export type ThemePreference = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

const STORAGE_KEY = 'theme';
const listeners = new Set<() => void>();
const prefersDark = () => window.matchMedia('(prefers-color-scheme: dark)');

function readPreference(): ThemePreference {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored === 'light' || stored === 'dark' ? stored : 'system';
  } catch {
    return 'system'; // storage blocked (private mode, etc.)
  }
}

let preference = readPreference();

function resolve(pref: ThemePreference): ResolvedTheme {
  if (pref === 'system') return prefersDark().matches ? 'dark' : 'light';
  return pref;
}

function apply() {
  const theme = resolve(preference);
  document.documentElement.dataset.theme = theme;
  // Keep in sync with index.html: iOS reads this when the Home Screen app starts or is added.
  document
    .querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')
    ?.setAttribute('content', theme === 'dark' ? 'black-translucent' : 'default');
  listeners.forEach((listener) => listener());
}

export function setThemePreference(next: ThemePreference) {
  preference = next;
  try {
    // "system" is the default, so it's stored as the absence of a choice.
    if (next === 'system') localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // still applies for this session
  }
  apply();
}

/** Call once at startup: applies the theme and follows OS changes / other tabs. */
export function initTheme() {
  apply();
  prefersDark().addEventListener('change', () => {
    if (preference === 'system') apply();
  });
  window.addEventListener('storage', (e) => {
    if (e.key !== STORAGE_KEY) return;
    preference = readPreference();
    apply();
  });
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** The user's choice: light, dark, or system. */
export const useThemePreference = () => useSyncExternalStore(subscribe, () => preference);

/** What's actually showing right now — for "System (currently dark)". */
export const useResolvedTheme = () => useSyncExternalStore(subscribe, () => resolve(preference));
