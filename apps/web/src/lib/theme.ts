import { useEffect, useState, useSyncExternalStore } from 'react';

// Two independent choices. Appearance is light / dark / system. Theme is the look: `default`,
// `cartoon` (cartoon palette + pixel art, both light and dark) or `console` (one phosphor color
// on black, always dark). Their colors live in index.css (`data-skin`, `data-crt`), not here.
export type Appearance = 'light' | 'dark' | 'system';
export type ThemeName = 'default' | 'cartoon' | 'console';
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

/** Cartoon's sidebar sky: follow the clock (between two times of day), or pin it. */
export type SkyMode = 'clock' | 'day' | 'night';
export type Sky = { mode: SkyMode; dayStart: string; nightStart: string };

// `theme` keeps its old name and meaning (the appearance), so existing choices carry over.
const APPEARANCE_KEY = 'theme';
const THEME_KEY = 'theme-name';
const PHOSPHOR_KEY = 'crt-phosphor';
const ACCENT_KEY = 'crt-accent';
const SKY_KEY = 'sky';
const SKY_DAY_KEY = 'sky-day';
const SKY_NIGHT_KEY = 'sky-night';
const KEYS = [
  APPEARANCE_KEY,
  THEME_KEY,
  PHOSPHOR_KEY,
  ACCENT_KEY,
  SKY_KEY,
  SKY_DAY_KEY,
  SKY_NIGHT_KEY,
];

const DEFAULT_PHOSPHOR: Phosphor = 'amber';
export const DEFAULT_DAY_START = '07:00';
export const DEFAULT_NIGHT_START = '19:00';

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

// The retro display used to be an appearance (`theme: crt`); it is now the Console theme.
// Keep in sync with the inline script in index.html, which does the same before first paint.
function migrate() {
  if (read(APPEARANCE_KEY) !== 'crt') return;
  write(THEME_KEY, 'console');
  write(APPEARANCE_KEY, null);
}

function readAppearance(): Appearance {
  const stored = read(APPEARANCE_KEY);
  return stored === 'light' || stored === 'dark' ? stored : 'system';
}

function readThemeName(): ThemeName {
  const stored = read(THEME_KEY);
  // The cartoon theme was stored under another name before: whoever picked it keeps it.
  return stored === null || stored === 'console' ? (stored ?? 'default') : 'cartoon';
}

function readCrt(): Crt {
  const stored = PHOSPHORS.find((p) => p.value === read(PHOSPHOR_KEY));
  return { phosphor: stored?.value ?? DEFAULT_PHOSPHOR, accent: read(ACCENT_KEY) !== 'off' };
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

function readSky(): Sky {
  const mode = read(SKY_KEY);
  const day = read(SKY_DAY_KEY);
  const night = read(SKY_NIGHT_KEY);
  return {
    mode: mode === 'day' || mode === 'night' ? mode : 'clock',
    dayStart: day && TIME.test(day) ? day : DEFAULT_DAY_START,
    nightStart: night && TIME.test(night) ? night : DEFAULT_NIGHT_START,
  };
}

migrate();
let appearance = readAppearance();
let themeName = readThemeName();
let crt = readCrt();
let sky = readSky();

function resolve(): ResolvedTheme {
  if (themeName === 'console') return 'dark';
  if (appearance === 'system') return prefersDark().matches ? 'dark' : 'light';
  return appearance;
}

function apply() {
  const root = document.documentElement;
  // A theme is a set of tokens on top of light or dark, so shadcn's `dark:` variant (keyed on
  // data-theme) keeps working in every theme.
  root.dataset.theme = resolve();
  if (themeName === 'default') delete root.dataset.skin;
  else root.dataset.skin = themeName;
  if (themeName === 'console') {
    root.dataset.crt = crt.phosphor;
    if (crt.accent) root.dataset.crtAccent = '';
    else delete root.dataset.crtAccent;
  } else {
    delete root.dataset.crt;
    delete root.dataset.crtAccent;
  }
  listeners.forEach((listener) => listener());
}

export function setAppearance(next: Appearance) {
  appearance = next;
  // "system" is the default, so it's stored as the absence of a choice.
  write(APPEARANCE_KEY, next === 'system' ? null : next);
  apply();
}

export function setThemeName(next: ThemeName) {
  themeName = next;
  write(THEME_KEY, next === 'default' ? null : next);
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

export function setSky(next: Partial<Sky>) {
  sky = { ...sky, ...next };
  if (next.dayStart !== undefined && !TIME.test(next.dayStart)) sky.dayStart = DEFAULT_DAY_START;
  if (next.nightStart !== undefined && !TIME.test(next.nightStart)) {
    sky.nightStart = DEFAULT_NIGHT_START;
  }
  write(SKY_KEY, sky.mode === 'clock' ? null : sky.mode);
  write(SKY_DAY_KEY, sky.dayStart === DEFAULT_DAY_START ? null : sky.dayStart);
  write(SKY_NIGHT_KEY, sky.nightStart === DEFAULT_NIGHT_START ? null : sky.nightStart);
  listeners.forEach((listener) => listener());
}

/** Call once at startup: applies the theme and follows OS changes / other tabs. */
export function initTheme() {
  apply();
  prefersDark().addEventListener('change', () => {
    if (appearance === 'system') apply();
  });
  window.addEventListener('storage', (e) => {
    if (e.key !== null && !KEYS.includes(e.key)) return;
    appearance = readAppearance();
    themeName = readThemeName();
    crt = readCrt();
    sky = readSky();
    apply();
  });
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** Light, dark or system. */
export const useAppearance = () => useSyncExternalStore(subscribe, () => appearance);

/** The look: default, cartoon or console. */
export const useThemeName = () => useSyncExternalStore(subscribe, () => themeName);

/** What's actually showing right now — for "System (currently dark)". */
export const useResolvedTheme = () => useSyncExternalStore(subscribe, resolve);

/** The console theme's own options; only meaningful while the theme is `console`. */
export const useCrt = () => useSyncExternalStore(subscribe, () => crt);

/** The Cartoon sky settings. */
export const useSky = () => useSyncExternalStore(subscribe, () => sky);

const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/**
 * Whether `now` falls in the day, between `dayStart` and `nightStart` ('HH:MM'). Handles a day
 * that wraps midnight (a night owl's day of 14:00–03:00). Equal times mean always day.
 */
export function isDaytime(now: Date, dayStart: string, nightStart: string): boolean {
  const t = now.getHours() * 60 + now.getMinutes();
  const day = minutes(dayStart);
  const night = minutes(nightStart);
  if (day === night) return true;
  return day < night ? t >= day && t < night : t >= day || t < night;
}

/** Day or night for the sidebar sky, following the clock (re-checked every minute) or pinned. */
export function useSkyTime(): 'day' | 'night' {
  const { mode, dayStart, nightStart } = useSky();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (mode !== 'clock') return;
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, [mode]);
  if (mode !== 'clock') return mode;
  return isDaytime(now, dayStart, nightStart) ? 'day' : 'night';
}
