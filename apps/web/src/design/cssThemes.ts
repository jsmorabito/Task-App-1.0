/**
 * Reads the themes' colors out of index.css the way a browser would: which `:root…` blocks apply to
 * a theme, which one wins, and what `var()` and `color-mix()` come to. Pure, and not a full CSS
 * parser: it knows only what the theme blocks use, and throws on anything else rather than guess.
 */

/** The attributes on <html>, e.g. `{ 'data-theme': 'dark' }`. */
export type RootAttributes = Record<string, string>;

/** Channels and alpha from 0 to 1. */
export type Color = { r: number; g: number; b: number; a: number };

type Block = { selector: string; vars: Map<string, string> };

/** The top-level rules, in order, with the custom properties they set. */
function parseBlocks(source: string): Block[] {
  const css = source.replace(/\/\*[\s\S]*?\*\//g, '');
  const blocks: Block[] = [];
  let depth = 0;
  let start = 0;
  let selector = '';
  for (let i = 0; i < css.length; i++) {
    if (css[i] === '{') {
      if (depth++ === 0) {
        selector = css.slice(start, i).split(';').at(-1)!.trim();
        start = i + 1;
      }
    } else if (css[i] === '}' && --depth === 0) {
      const body = css.slice(start, i);
      start = i + 1;
      if (selector.startsWith('@')) continue;
      const vars = new Map<string, string>();
      for (const declaration of body.split(';')) {
        const match = /^\s*(--[\w-]+)\s*:\s*([\s\S]+?)\s*$/.exec(declaration);
        if (match) vars.set(match[1]!, match[2]!.replace(/\s+/g, ' '));
      }
      if (vars.size) blocks.push({ selector, vars });
    }
  }
  return blocks;
}

/** Splits on commas that are not inside parentheses. */
function splitArgs(text: string): string[] {
  const parts = [''];
  let depth = 0;
  for (const char of text) {
    if (char === '(') depth++;
    if (char === ')') depth--;
    if (char === ',' && depth === 0) parts.push('');
    else parts[parts.length - 1] += char;
  }
  return parts.map((part) => part.trim());
}

/** How specifically a selector matches <html> itself, or null when it doesn't (or is for a child). */
function matchRoot(selector: string, attributes: RootAttributes): number | null {
  const is = /^:is\((.*)\)$/s.exec(selector);
  const scores = splitArgs(is ? is[1]! : selector).map((part) => {
    const root = /^:root((?:\[[\w-]+(?:='[^']*')?\])*)$/.exec(part);
    if (!root) return null;
    const wanted = [...root[1]!.matchAll(/\[([\w-]+)(?:='([^']*)')?\]/g)];
    const matches = wanted.every(([, name, value]) =>
      value === undefined ? name! in attributes : attributes[name!] === value,
    );
    return matches ? wanted.length : null;
  });
  const matching = scores.filter((score) => score !== null);
  return matching.length ? Math.max(...matching) : null;
}

/** Every custom property on <html> with these attributes, still unresolved. */
export function rootVariables(css: string, attributes: RootAttributes): Map<string, string> {
  const matching = parseBlocks(css).flatMap(({ selector, vars }) => {
    const specificity = matchRoot(selector, attributes);
    return specificity === null ? [] : [{ specificity, vars }];
  });
  // A stable sort: between equals, the later block wins, as in CSS.
  matching.sort((a, b) => a.specificity - b.specificity);
  return new Map(matching.flatMap(({ vars }) => [...vars]));
}

export function parseHex(hex: string): Color {
  const match = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(hex);
  if (!match) throw new Error(`Not a #rrggbb color: ${hex}`);
  const channel = (i: number) => parseInt(match[1]!.slice(i, i + 2), 16) / 255;
  return {
    r: channel(0),
    g: channel(2),
    b: channel(4),
    a: match[2] ? parseInt(match[2], 16) / 255 : 1,
  };
}

/** `#rrggbb`, or `#rrggbbaa` when it is see-through. */
export function toHex({ r, g, b, a }: Color): string {
  const byte = (value: number) =>
    // A half rounds up, as in browsers, also when it comes out as 43.49999999.
    Math.round(Math.min(1, Math.max(0, value)) * 255 + 1e-6)
      .toString(16)
      .padStart(2, '0');
  const alpha = byte(a);
  return `#${byte(r)}${byte(g)}${byte(b)}${alpha === 'ff' ? '' : alpha}`;
}

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const fromLinear = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);

type Triple = [number, number, number];

function toOklab(color: Color): Triple {
  const [r, g, b] = [toLinear(color.r), toLinear(color.g), toLinear(color.b)];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function fromOklab([L, a, b]: Triple): Color {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return {
    r: fromLinear(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    g: fromLinear(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    b: fromLinear(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
    a: 1,
  };
}

export type MixSpace = 'srgb' | 'oklab' | 'oklch';

/** `color-mix(in <space>, from, to <amount>)` for two solid colors; `amount` is from 0 to 1. */
export function mix(space: MixSpace, from: Color, to: Color, amount: number): Color {
  if (from.a !== 1 || to.a !== 1) throw new Error('Mixing see-through colors is not supported');
  const blend = (x: number, y: number) => x + (y - x) * amount;
  if (space === 'srgb') {
    return { r: blend(from.r, to.r), g: blend(from.g, to.g), b: blend(from.b, to.b), a: 1 };
  }
  const a = toOklab(from);
  const b = toOklab(to);
  if (space === 'oklab') {
    return fromOklab([blend(a[0], b[0]), blend(a[1], b[1]), blend(a[2], b[2])]);
  }
  // oklch goes around the color wheel, the shorter way. A gray has no hue, so it takes the other's.
  const chroma = [Math.hypot(a[1], a[2]), Math.hypot(b[1], b[2])] as const;
  let hueA = Math.atan2(a[2], a[1]);
  let hueB = Math.atan2(b[2], b[1]);
  if (chroma[0] < 4e-6) hueA = hueB;
  if (chroma[1] < 4e-6) hueB = hueA;
  let turn = hueB - hueA;
  if (turn > Math.PI) turn -= 2 * Math.PI;
  if (turn < -Math.PI) turn += 2 * Math.PI;
  const c = blend(chroma[0], chroma[1]);
  const hue = hueA + turn * amount;
  return fromOklab([blend(a[0], b[0]), c * Math.cos(hue), c * Math.sin(hue)]);
}

/** The color a custom property ends up as. */
export function resolveColor(vars: Map<string, string>, value: string, seen: string[] = []): Color {
  const reference = /^var\((--[\w-]+)\)$/.exec(value);
  if (reference) {
    const name = reference[1]!;
    const next = vars.get(name);
    if (next === undefined) throw new Error(`${name} is not set in this theme`);
    if (seen.includes(name)) throw new Error(`${name} refers to itself`);
    return resolveColor(vars, next, [...seen, name]);
  }
  const mixed = /^color-mix\(in (srgb|oklab|oklch), (.+)\)$/.exec(value);
  if (mixed) {
    const [first, second, ...rest] = splitArgs(mixed[2]!);
    const share = /^(.+) (?:([\d.]+)%|var\((--[\w-]+)\))$/.exec(first ?? '');
    const percent = share && (share[2] ?? vars.get(share[3]!)?.replace('%', ''));
    if (!share || !second || rest.length || !percent || Number.isNaN(Number(percent))) {
      throw new Error(`Can't read ${value}`);
    }
    const part = Number(percent) / 100;
    const from = resolveColor(vars, share[1]!, seen);
    if (second === 'transparent') return { ...from, a: from.a * part };
    return mix(mixed[1] as MixSpace, from, resolveColor(vars, second, seen), 1 - part);
  }
  return parseHex(value);
}
