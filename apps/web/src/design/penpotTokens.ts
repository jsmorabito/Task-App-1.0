import {
  mix,
  resolveColor,
  rootVariables,
  toHex,
  type Color,
  type RootAttributes,
} from './cssThemes';

/**
 * The color tokens of the Penpot design system, worked out from index.css. `color.*` are the CSS
 * variables themselves. `state.*` and `component.*` are the tints the components make of them with
 * Tailwind classes, which CSS has no name for: each names the classes it copies (`from`), and the
 * test fails when one is gone from its file, so a changed tint can't be forgotten here.
 */

/** Penpot's token sets, by name, and the <html> attributes each stands for. */
export const THEMES: Record<string, RootAttributes> = {
  'theme/default-light': {},
  'theme/default-dark': { 'data-theme': 'dark' },
  'theme/cartoon-daytime': { 'data-skin': 'cartoon' },
  'theme/cartoon-bedtime': { 'data-skin': 'cartoon', 'data-theme': 'dark' },
  ...Object.fromEntries(
    ['amber', 'green', 'white', 'ice', 'orange', 'cyan', 'red'].map((phosphor) => [
      `theme/console-${phosphor}`,
      { 'data-skin': 'crt', 'data-theme': 'dark', 'data-crt': phosphor },
    ]),
  ),
};

/** On top of a Console theme: danger gets its own color. */
export const ACCENT_SET = 'option/console-danger-accent';

const VARIABLES = [
  'background',
  'foreground',
  'card',
  'popover',
  'primary',
  'primary-foreground',
  'secondary',
  'muted',
  'muted-foreground',
  'accent',
  'destructive',
  'destructive-foreground',
  'border',
  'input',
  'control',
  'ring',
  'panel',
  'raised',
  'scrim',
  'started',
  'completed',
  'urgent',
];

type Theme = {
  dark: boolean;
  cartoon: boolean;
  /** A CSS variable's color, at `percent` opacity (Tailwind's `/80`). */
  color: (name: string, percent?: number) => Color;
};

/** A file under src/, and the classes (or CSS) in it. */
type Source = [file: string, ...classes: string[]];
type Recipe = { from: Source[]; value: (theme: Theme) => Color };

const BUTTON = 'components/ui/button.tsx';
const INPUT = 'components/ui/input.tsx';
const TABS = 'components/ui/tabs.tsx';
const SWITCH = 'components/ui/switch.tsx';
const MENU = 'components/ui/dropdown-menu.tsx';
const CSS = 'index.css';
const NONE: Color = { r: 0, g: 0, b: 0, a: 0 };

/** The same variable in light and dark, with its own opacity in each. */
const tint =
  (name: string, light: number, dark = light) =>
  (t: Theme) =>
    t.color(name, t.dark ? dark : light);

export const RECIPES: Record<string, Recipe> = {
  'state.primary-hover': {
    from: [[BUTTON, 'hover:bg-primary/80']],
    value: tint('primary', 80),
  },
  'state.primary-subtle': {
    from: [['components/BottomTabBar.tsx', 'data-active:bg-primary/15']],
    value: tint('primary', 15),
  },
  'state.secondary-hover': {
    from: [[BUTTON, 'hover:bg-[color-mix(in_oklch,var(--secondary),var(--foreground)_5%)]']],
    value: (t) => mix('oklch', t.color('secondary'), t.color('foreground'), 0.05),
  },
  'state.ghost-hover': {
    from: [[BUTTON, 'hover:bg-muted', 'dark:hover:bg-muted/50']],
    value: tint('muted', 100, 50),
  },
  'state.destructive-subtle': {
    from: [[BUTTON, 'bg-destructive/8', 'dark:bg-destructive/10']],
    value: tint('destructive', 8, 10),
  },
  'state.destructive-subtle-hover': {
    from: [[BUTTON, 'hover:bg-destructive/12', 'dark:hover:bg-destructive/16']],
    value: tint('destructive', 12, 16),
  },
  'state.destructive-highlight': {
    from: [
      [
        MENU,
        'data-[variant=destructive]:focus:bg-destructive/10',
        'dark:data-[variant=destructive]:focus:bg-destructive/16',
      ],
    ],
    value: tint('destructive', 10, 16),
  },
  'state.destructive-hover': {
    from: [[BUTTON, 'hover:bg-[color-mix(in_oklab,var(--destructive),var(--foreground)_15%)]']],
    value: (t) => mix('oklab', t.color('destructive'), t.color('foreground'), 0.15),
  },
  'state.destructive-focus-ring': {
    from: [[BUTTON, 'focus-visible:ring-destructive/40']],
    value: tint('destructive', 40),
  },
  'state.focus-ring': {
    from: [[BUTTON, 'focus-visible:ring-ring/50']],
    value: tint('ring', 50),
  },
  'state.invalid-ring': {
    from: [[INPUT, 'aria-invalid:ring-destructive/20', 'dark:aria-invalid:ring-destructive/40']],
    value: tint('destructive', 20, 40),
  },
  'state.selected-soft': {
    from: [['routes/InboxPage.tsx', 'data-[selected=true]:bg-accent/60']],
    value: tint('accent', 60),
  },
  'state.sidebar-current': {
    from: [['components/SidebarSection.tsx', 'bg-primary/8']],
    value: tint('primary', 8),
  },
  'state.row-border': {
    from: [['components/IssueRow.tsx', 'border-border/60']],
    value: tint('border', 60),
  },
  'state.bar': {
    from: [['routes/IssueListPage.tsx', 'bg-background/90']],
    value: tint('background', 90),
  },
  'state.floating-bar': {
    from: [['components/BottomTabBar.tsx', 'bg-background/60']],
    value: tint('background', 60),
  },
  'state.footer': {
    from: [['components/ui/dialog.tsx', 'bg-muted/50']],
    value: tint('muted', 50),
  },
  'component.button-primary-border': {
    from: [
      [BUTTON, 'border-transparent'],
      [CSS, 'border: 2px solid var(--ink-line)', 'border-color: var(--primary)'],
    ],
    value: (t) => (t.cartoon ? t.color(t.dark ? 'primary' : 'ink-line') : NONE),
  },
  'component.button-outline-bg': {
    from: [[BUTTON, 'bg-background', 'dark:bg-input/30']],
    value: (t) => (t.dark ? t.color('input', 30) : t.color('background')),
  },
  'component.button-outline-bg-hover': {
    from: [[BUTTON, 'hover:bg-muted', 'dark:hover:bg-input/50']],
    value: (t) => (t.dark ? t.color('input', 50) : t.color('muted')),
  },
  'component.button-outline-border': {
    from: [
      [BUTTON, 'border-border', 'dark:border-input'],
      [CSS, '--control: var(--input)', 'border: 2px solid var(--ink-line)'],
    ],
    value: (t) => t.color(t.cartoon ? 'ink-line' : t.dark ? 'input' : 'border'),
  },
  'component.field-bg': {
    from: [[INPUT, 'bg-transparent', 'dark:bg-input/30']],
    value: (t) => (t.dark ? t.color('input', 30) : NONE),
  },
  'component.field-bg-disabled': {
    from: [[INPUT, 'disabled:bg-input/50', 'dark:disabled:bg-input/80']],
    value: tint('input', 50, 80),
  },
  'component.field-border-invalid': {
    from: [[INPUT, 'aria-invalid:border-destructive', 'dark:aria-invalid:border-destructive/50']],
    value: tint('destructive', 100, 50),
  },
  'component.badge-destructive-bg': {
    from: [['components/ui/badge.tsx', 'bg-destructive/10', 'dark:bg-destructive/20']],
    value: tint('destructive', 10, 20),
  },
  'component.switch-off': {
    from: [[CSS, 'background-color: var(--control)']],
    value: tint('control', 100),
  },
  'component.switch-thumb-on': {
    from: [[SWITCH, 'bg-background', 'dark:data-checked:bg-primary-foreground']],
    value: (t) => t.color(t.dark ? 'primary-foreground' : 'background'),
  },
  'component.switch-thumb-off': {
    from: [[SWITCH, 'bg-background', 'dark:data-unchecked:bg-foreground']],
    value: (t) => t.color(t.dark ? 'foreground' : 'background'),
  },
  'component.tab-active-bg': {
    from: [[TABS, 'data-active:bg-background', 'dark:data-active:bg-input/30']],
    value: (t) => (t.dark ? t.color('input', 30) : t.color('background')),
  },
  'component.tab-active-border': {
    from: [
      [TABS, 'border-transparent', 'dark:data-active:border-input'],
      [CSS, '--control: var(--input)'],
    ],
    value: (t) => (t.dark ? t.color('input') : NONE),
  },
  'component.tab-inactive-text': {
    from: [[TABS, 'text-muted-foreground']],
    value: tint('muted-foreground', 100),
  },
  'component.overlay-border': {
    from: [
      ['components/ui/dialog.tsx', 'ring-foreground/10'],
      [CSS, 'border: 2px solid var(--ink-line)'],
    ],
    value: (t) => (t.cartoon ? t.color('ink-line') : t.color('foreground', 10)),
  },
  'component.command-field-bg': {
    from: [['components/ui/command.tsx', 'bg-input/30']],
    value: tint('input', 30),
  },
  'component.kbd-on-tooltip': {
    from: [
      [
        'components/ui/kbd.tsx',
        'in-data-[slot=tooltip-content]:bg-background/20',
        'dark:in-data-[slot=tooltip-content]:bg-background/10',
      ],
    ],
    value: tint('background', 20, 10),
  },
};

/** Console's accent, and the tints of it that the accent option points at. */
const ACCENT_TINTS = [10, 16, 20, 40, 50];

/** Token name → `#rrggbb[aa]`, or `{other.token}`. */
export type TokenSet = Record<string, string>;

function themeColors(css: string, attributes: RootAttributes): TokenSet {
  const vars = rootVariables(css, attributes);
  const theme: Theme = {
    dark: attributes['data-theme'] === 'dark',
    cartoon: attributes['data-skin'] === 'cartoon',
    color: (name, percent = 100) => {
      const color = resolveColor(vars, `var(--${name})`);
      return { ...color, a: (color.a * percent) / 100 };
    },
  };
  const tokens: TokenSet = {};
  for (const name of VARIABLES) tokens[`color.${name}`] = toHex(theme.color(name));
  for (const [name, recipe] of Object.entries(RECIPES)) tokens[name] = toHex(recipe.value(theme));
  if (theme.cartoon) {
    for (const name of ['ink', 'ink-line', 'ink-shadow']) {
      tokens[`cartoon.${name}`] = toHex(theme.color(name));
    }
  }
  if ('data-crt' in attributes) {
    tokens['console.accent'] = toHex(theme.color('crt-acc'));
    for (const percent of ACCENT_TINTS) {
      tokens[`console.accent-${percent}`] = toHex(theme.color('crt-acc', percent));
    }
    tokens['console.accent-hover'] = toHex(
      mix('oklab', theme.color('crt-acc'), theme.color('foreground'), 0.15),
    );
  }
  return tokens;
}

/**
 * What the accent changes, as references to the phosphor's own accent tokens, so one set serves all
 * seven phosphors.
 */
function accentColors(css: string): TokenSet {
  const perTheme = Object.values(THEMES)
    .filter((attributes) => 'data-crt' in attributes)
    .map((attributes) => {
      const off = themeColors(css, attributes);
      const on = themeColors(css, { ...attributes, 'data-crt-accent': '' });
      const accents = Object.entries(off).filter(([name]) => name.startsWith('console.'));
      const changed: TokenSet = {};
      for (const [name, value] of Object.entries(on)) {
        if (value === off[name]) continue;
        const accent = accents.find(([, color]) => color === value);
        if (!accent) throw new Error(`${name} with the accent (${value}) has no console.* token`);
        changed[name] = `{${accent[0]}}`;
      }
      return changed;
    });
  const [first, ...others] = perTheme;
  if (others.some((other) => JSON.stringify(other) !== JSON.stringify(first))) {
    throw new Error('The accent does not change the same tokens in every Console color');
  }
  return first!;
}

/** Every color token, by token set. */
export function penpotColors(css: string): Record<string, TokenSet> {
  const sets = Object.entries(THEMES).map(([set, attributes]) => [
    set,
    themeColors(css, attributes),
  ]);
  return { ...Object.fromEntries(sets), [ACCENT_SET]: accentColors(css) };
}

export type Difference = { set: string; token: string; penpot?: string; css?: string };

type Json = { [key: string]: unknown };
const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** `#ABCDEFff` and `#abcdef` are the same color. */
const normalize = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/^(#[0-9a-f]{6})ff$/, '$1');

/** The color tokens in one set of a Penpot export (nested groups), or of a plain name → value map. */
function readColors(node: Json, path: string[] = []): TokenSet {
  const found: TokenSet = {};
  for (const [key, value] of Object.entries(node)) {
    const name = [...path, key];
    if (typeof value === 'string' && !key.startsWith('$')) found[name.join('.')] = value;
    else if (isObject(value) && typeof value.$value === 'string') {
      if (value.$type === 'color') found[name.join('.')] = value.$value;
    } else if (isObject(value) && !('$value' in value)) {
      Object.assign(found, readColors(value, name));
    }
  }
  return found;
}

/** What to change in Penpot: no `penpot` = add the token, no `css` = remove it. */
export function compareColors(file: Json, colors: Record<string, TokenSet>): Difference[] {
  return Object.entries(colors).flatMap(([set, tokens]) => {
    const node = file[set];
    if (!isObject(node)) throw new Error(`There is no token set "${set}" in this file`);
    const current = readColors(node);
    const names = new Set([...Object.keys(tokens), ...Object.keys(current)]);
    return [...names].flatMap((token) => {
      const [penpot, css] = [current[token], tokens[token]];
      if (penpot !== undefined && css !== undefined && normalize(penpot) === normalize(css)) {
        return [];
      }
      return [{ set, token, penpot, css }];
    });
  });
}
