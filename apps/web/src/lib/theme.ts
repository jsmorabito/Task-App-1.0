import { useSyncExternalStore } from 'react';

// `crt` is the retro-display theme: always dark, one phosphor color, optionally one accent color
// for danger. Its colors live in index.css (`data-crt`, `data-crt-accent`), not here.
export type ThemePreference = 'light' | 'dark' | 'system' | 'crt';
export type ResolvedTheme = 'light' | 'dark';

export const PHOSPHORS = [
  { value: 'amber', label: 'Amber' },
  { value: 'green', label: 'Green' },
  { value: 'white', label: 'Paper white' },
  { value: 'ice', label: 'Ice blue' },
  { value: 'orange', label: 'Orange' },
  { value: 'cyan', label: 'Cyan' },
  { value: 'red', label: 'Red' },
] as const;

export type Phosphor = (typeof PHOSPHORS)[number]['value'];

type Crt = { phosphor: Phosphor; accent: boolean };

const STORAGE_KEY = 'theme';
const PHOSPHOR_KEY = 'crt-phosphor';
const ACCENT_KEY = 'crt-accent';
const DEFAULT_PHOSPHOR: Phosphor = 'amber';

const listeners = new Set<() => void>();
const prefersDark = () => window.matchMedia('(prefers-color-scheme: dark)');

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // storage blocked (private mode, etc.)
  }
}

// A default is stored as the absence of a choice, like "system" below.
function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // still applies for this session
  }
}

function readPreference(): ThemePreference {
  const stored = read(STORAGE_KEY);
  return stored === 'light' || stored === 'dark' || stored === 'crt' ? stored : 'system';
}

function readCrt(): Crt {
  const stored = PHOSPHORS.find((p) => p.value === read(PHOSPHOR_KEY));
  return { phosphor: stored?.value ?? DEFAULT_PHOSPHOR, accent: read(ACCENT_KEY) !== 'off' };
}

let preference = readPreference();
let crt = readCrt();

function resolve(pref: ThemePreference): ResolvedTheme {
  if (pref === 'crt') return 'dark';
  if (pref === 'system') return prefersDark().matches ? 'dark' : 'light';
  return pref;
}

function apply() {
  const root = document.documentElement;
  // The retro theme is a dark theme with its own tokens on top, so shadcn's `dark:` variant
  // (keyed on data-theme) keeps working.
  root.dataset.theme = resolve(preference);
  if (preference === 'crt') {
    root.dataset.crt = crt.phosphor;
    if (crt.accent) root.dataset.crtAccent = '';
    else delete root.dataset.crtAccent;
  } else {
    delete root.dataset.crt;
    delete root.dataset.crtAccent;
  }
  listeners.forEach((listener) => listener());
}

export function setThemePreference(next: ThemePreference) {
  preference = next;
  // "system" is the default, so it's stored as the absence of a choice.
  write(STORAGE_KEY, next === 'system' ? null : next);
  apply();
}

export function setPhosphor(next: Phosphor) {
  crt = { ...crt, phosphor: next };
  write(PHOSPHOR_KEY, next === DEFAULT_PHOSPHOR ? null : next);
  apply();
}

export function setCrtAccent(next: boolean) {
  crt = { ...crt, accent: next };
  write(ACCENT_KEY, next ? null : 'off');
  apply();
}

/** Call once at startup: applies the theme and follows OS changes / other tabs. */
export function initTheme() {
  apply();
  prefersDark().addEventListener('change', () => {
    if (preference === 'system') apply();
  });
  window.addEventListener('storage', (e) => {
    if (e.key !== STORAGE_KEY && e.key !== PHOSPHOR_KEY && e.key !== ACCENT_KEY) return;
    preference = readPreference();
    crt = readCrt();
    apply();
  });
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** The user's choice: light, dark, system, or the retro display. */
export const useThemePreference = () => useSyncExternalStore(subscribe, () => preference);

/** What's actually showing right now — for "System (currently dark)". */
export const useResolvedTheme = () => useSyncExternalStore(subscribe, () => resolve(preference));

/** The retro theme's own options; only meaningful while the preference is `crt`. */
export const useCrt = () => useSyncExternalStore(subscribe, () => crt);
