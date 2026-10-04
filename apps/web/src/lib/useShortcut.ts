import { useEffect, useRef } from 'react';
import {
  inTextField,
  overlayOpen,
  shortcutsSuspended,
  type Binding,
  type Shortcut,
} from './shortcuts';

/** Apple devices write the modifier as ⌘ and press Meta; everyone else, Ctrl. */
export const isApple = () =>
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

type Chord = { mod: boolean; ctrl: boolean; alt: boolean; shift: boolean; key: string };

/** How long the second key of a sequence ("G then I") may wait for the first. */
const SEQUENCE_MS = 1500;

const KEY_NAMES: Record<string, string> = {
  enter: 'Enter',
  esc: 'Escape',
  backspace: 'Backspace',
  up: 'ArrowUp',
  down: 'ArrowDown',
  left: 'ArrowLeft',
  right: 'ArrowRight',
  tab: 'Tab',
};

/** The physical key of a punctuation character on a US layout, for chords that change `key`. */
const CODES: Record<string, string> = {
  '.': 'Period',
  ',': 'Comma',
  "'": 'Quote',
  '/': 'Slash',
  '\\': 'Backslash',
  '[': 'BracketLeft',
  ']': 'BracketRight',
  '-': 'Minus',
  ';': 'Semicolon',
};

function parseChord(text: string): Chord {
  const parts = text.split('+');
  // `mod+shift++` isn't used, but a lone "+" key would be the last, empty part.
  const key = parts.pop() || '+';
  const has = (m: string) => parts.includes(m);
  return { mod: has('mod'), ctrl: has('ctrl'), alt: has('alt'), shift: has('shift'), key };
}

export const parseBinding = (binding: Binding): Chord[] => binding.split(' ').map(parseChord);

/** The digit a `1-9` chord matched, from the physical key (Shift turns `1` into `!`). */
export function digitOf(e: KeyboardEvent): number | null {
  const m = /^Digit(\d)$/.exec(e.code) ?? /^(\d)$/.exec(e.key);
  return m ? Number(m[1]) : null;
}

function keyMatches(chord: Chord, e: KeyboardEvent): boolean {
  const { key } = chord;
  if (key === '1-9') {
    const d = digitOf(e);
    return d !== null && d >= 1;
  }
  const named = KEY_NAMES[key];
  if (named) return e.key === named;
  // A letter is the character typed, so other layouts (Dvorak, AZERTY) get the key they read.
  // Only with ⌥/⌘/Ctrl, which can change the character (⌥F types "ƒ" on a Mac), the physical key.
  const held = chord.mod || chord.ctrl || chord.alt;
  if (/^[a-z]$/.test(key))
    return e.key.toLowerCase() === key || (held && e.code === `Key${key.toUpperCase()}`);
  if (/^\d$/.test(key)) return e.key === key || (held && e.code === `Digit${key}`);
  // Punctuation: the character itself, or (when a modifier changed the character, like ⇧, → <,
  // or ⌥ on a Mac) the physical key. The in-app browser sends no `code`, so both are checked.
  // Bare, the character must match: `?` is ⇧/ on the same key as `/`.
  const modified = chord.mod || chord.ctrl || chord.alt || chord.shift;
  return e.key === key || (modified && !!CODES[key] && e.code === CODES[key]);
}

function chordMatches(chord: Chord, e: KeyboardEvent): boolean {
  const apple = isApple();
  const wantMeta = apple && chord.mod;
  const wantCtrl = chord.ctrl || (!apple && chord.mod);
  if (e.metaKey !== wantMeta || e.ctrlKey !== wantCtrl || e.altKey !== chord.alt) return false;
  // A symbol typed with Shift (`?`, `#`) is written without it; letters and named keys are exact.
  const symbol = !/^([a-z]|\d|1-9)$/.test(chord.key) && !KEY_NAMES[chord.key];
  if (!(symbol && !chord.shift) && e.shiftKey !== chord.shift) return false;
  return keyMatches(chord, e);
}

const bare = (c: Chord) => !c.mod && !c.ctrl && !c.alt;

type Options = {
  enabled?: boolean;
  /** Also fire while a text field has focus (⌘K). Bare keys never do. */
  inFields?: boolean;
  /** Also fire while a dialog, popover or menu is open (⌘K toggling the palette shut). */
  overDialogs?: boolean;
  /** A last say on one key press, e.g. leave ⌘K to the editor while text is selected there. */
  when?: (e: KeyboardEvent) => boolean;
};

type Entry = {
  sequences: Chord[][];
  handler: { current: (e: KeyboardEvent) => void };
  options: Options;
};

// Newest last: when two mounted components bind the same keys, the one mounted later wins (a page's
// binding over the layout's).
const entries: Entry[] = [];
let pending: { chord: Chord; at: number } | null = null;

function allowed(entry: Entry, chord: Chord, e: KeyboardEvent): boolean {
  if (entry.options.enabled === false) return false;
  if (entry.options.when && !entry.options.when(e)) return false;
  if (bare(chord)) return !shortcutsSuspended(e.target);
  if (!entry.options.inFields && inTextField(e.target)) return false;
  return !!entry.options.overDialogs || !overlayOpen();
}

function run(entry: Entry, e: KeyboardEvent) {
  e.preventDefault();
  // Nothing else should act on it too (a list's own `s`, React handlers): this runs first, in the
  // capture phase on `window`.
  e.stopPropagation();
  entry.handler.current(e);
}

function onKeyDown(e: KeyboardEvent) {
  if (e.defaultPrevented || e.isComposing) return;
  if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;

  const prefix = pending && Date.now() - pending.at < SEQUENCE_MS ? pending.chord : null;
  pending = null;
  if (prefix) {
    for (let i = entries.length - 1; i >= 0; i--) {
      const entry = entries[i];
      const hit = entry.sequences.some(
        (seq) =>
          seq.length === 2 &&
          seq[0].key === prefix.key &&
          chordMatches(seq[1], e) &&
          allowed(entry, seq[1], e),
      );
      if (hit) return run(entry, e);
    }
  }

  if (e.repeat) return;
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i];
    const seq = entry.sequences.find(
      (q) => q.length === 1 && chordMatches(q[0], e) && allowed(entry, q[0], e),
    );
    if (seq) return run(entry, e);
  }

  // The first key of a sequence isn't consumed (a list's `o` still opens its row, a `p` its
  // priority picker); if whatever else handles it takes it, the sequence is off.
  const starts = entries.some((entry) =>
    entry.sequences.some((q) => q.length === 2 && chordMatches(q[0], e) && allowed(entry, q[0], e)),
  );
  if (starts) {
    const chord = parseChord(e.key.toLowerCase());
    pending = { chord, at: Date.now() };
    setTimeout(() => {
      if (e.defaultPrevented && pending?.chord === chord) pending = null;
    });
  }
}

if (typeof window !== 'undefined') window.addEventListener('keydown', onKeyDown, true);

/**
 * Bind a shortcut from `SHORTCUTS` (or raw bindings). Bare keys and Shift+key are suspended while
 * typing or while a dialog/popover/menu is open (`shortcutsSuspended`); modifier chords too, unless
 * `inFields` / `overDialogs`. A matched key is consumed — default prevented, propagation stopped.
 */
export function useShortcut(
  shortcut: Shortcut | Binding[],
  handler: (e: KeyboardEvent) => void,
  options: Options = {},
) {
  const ref = useRef(handler);
  ref.current = handler;
  const keys = Array.isArray(shortcut) ? shortcut : shortcut.keys;
  const id = keys.join('|');
  const { enabled = true, inFields = false, overDialogs = false } = options;
  const when = useRef(options.when);
  when.current = options.when;

  useEffect(() => {
    if (!enabled) return;
    const entry: Entry = {
      sequences: id.split('|').map(parseBinding),
      handler: ref,
      options: { inFields, overDialogs, when: (e) => when.current?.(e) ?? true },
    };
    entries.push(entry);
    return () => {
      entries.splice(entries.indexOf(entry), 1);
    };
  }, [id, enabled, inFields, overDialogs]);
}

/** How a binding's keys are written in the sheet and in menus: `⌘ ⇧ M`, `G then I`. */
export function bindingLabels(binding: Binding): string[][] {
  const apple = isApple();
  return parseBinding(binding).map((c) => [
    ...(c.ctrl ? ['Ctrl'] : []),
    ...(c.mod ? [apple ? '⌘' : 'Ctrl'] : []),
    ...(c.alt ? [apple ? '⌥' : 'Alt'] : []),
    ...(c.shift ? ['⇧'] : []),
    keyLabel(c.key),
  ]);
}

const KEY_LABELS: Record<string, string> = {
  enter: 'Enter',
  esc: 'Esc',
  backspace: '⌫',
  up: '↑',
  down: '↓',
  left: '←',
  right: '→',
  tab: 'Tab',
};

const keyLabel = (key: string) => KEY_LABELS[key] ?? key.toUpperCase();

/** How the modifier is written on this platform: "⌘" on Apple devices, "Ctrl" elsewhere. */
export const modKeyLabel = () => (isApple() ? '⌘' : 'Ctrl');
