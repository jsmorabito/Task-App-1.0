import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { mix, parseHex, resolveColor, rootVariables, toHex } from './cssThemes';
import { ACCENT_SET, compareColors, penpotColors, RECIPES, THEMES } from './penpotTokens';

const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const css = read('index.css');

test('the more specific block wins, and the later one between equals', () => {
  const sample = `
    :root[data-theme='dark'] { --a: #111111; --b: #111111; }
    :root { --a: #222222; --b: #222222; --c: #222222; }
    :root[data-crt] { --b: #333333; }
    :root[data-theme='dark'] main { --c: #444444; }
    @media print { :root { --c: #555555; } }`;
  const vars = rootVariables(sample, { 'data-theme': 'dark', 'data-crt': 'red' });
  assert.deepEqual(Object.fromEntries(vars), {
    '--a': '#111111',
    '--b': '#333333',
    '--c': '#222222',
  });
});

test('var() and color-mix() are worked out', () => {
  const vars = new Map([
    ['--fg', '#ffffff'],
    ['--bg', '#000000'],
    ['--dim', '40%'],
    ['--loop', 'var(--loop)'],
  ]);
  const hex = (value: string) => toHex(resolveColor(vars, value));
  assert.equal(hex('color-mix(in srgb, var(--fg) 20%, var(--bg))'), '#333333');
  assert.equal(hex('color-mix(in srgb, var(--fg) var(--dim), var(--bg))'), '#666666');
  assert.equal(hex('color-mix(in srgb, var(--fg) 50%, transparent)'), '#ffffff80');
  assert.throws(() => hex('var(--loop)'), /refers to itself/);
  assert.throws(() => hex('var(--gone)'), /not set/);
  assert.throws(() => hex('rebeccapurple'), /Not a #rrggbb/);
});

test('mixing matches the browser', () => {
  // Read from a canvas in Chromium.
  const red = (foreground: string, destructive: string) =>
    toHex(mix('oklab', parseHex(destructive), parseHex(foreground), 0.15));
  assert.equal(red('#1d2025', '#c2261a'), '#a82b21');
  assert.equal(red('#f3ecdc', '#ff6b60'), '#ff8173');

  const vars = rootVariables(css, { 'data-theme': 'dark', 'data-crt': 'x' });
  const phosphor = (fg: string, bg: string) => {
    const themed = new Map([...vars, ['--crt-fg', fg], ['--crt-bg', bg]]);
    return ['--muted', '--border'].map((name) => toHex(resolveColor(themed, `var(${name})`)));
  };
  assert.deepEqual(phosphor('#ffb000', '#140c00'), ['#2c1c00', '#483000']);
  assert.deepEqual(phosphor('#7fdfff', '#020b16'), ['#0f202d', '#1e3a49']);
});

test('every theme gives the same tokens, apart from its own', () => {
  const colors = penpotColors(css);
  const shared = (set: string) =>
    Object.keys(colors[set]!).filter((name) => !/^(cartoon|console)\./.test(name));
  for (const set of Object.keys(THEMES)) {
    assert.deepEqual(shared(set), shared('theme/default-light'), set);
  }
  assert.equal(colors[ACCENT_SET]!['color.destructive'], '{console.accent}');
  assert.equal(colors[ACCENT_SET]!['color.primary'], undefined);
});

test('the classes each tint copies are still in the app', () => {
  for (const [token, { from }] of Object.entries(RECIPES)) {
    for (const [file, ...classes] of from) {
      // Whole classes only: `bg-destructive/1` must not be found in `bg-destructive/10`.
      const words = new Set(read(file).split(/[\s'"`]+/));
      for (const name of classes) {
        const found = file.endsWith('.css') ? read(file).includes(`${name};`) : words.has(name);
        assert.ok(found, `${token}: "${name}" is no longer in ${file}. Update its recipe.`);
      }
    }
  }
});

test('a Penpot export is compared by color, ignoring other tokens', () => {
  const file = {
    set: {
      color: {
        same: { $value: '#ABCDEFff', $type: 'color' },
        old: { $value: '#000000', $type: 'color' },
        gone: { $value: '#000000', $type: 'color' },
      },
      radius: { sm: { $value: '4', $type: 'borderRadius' } },
    },
  };
  const wanted = {
    set: { 'color.same': '#abcdef', 'color.old': '#111111', 'color.new': '#222222' },
  };
  assert.deepEqual(compareColors(file, wanted), [
    { set: 'set', token: 'color.old', penpot: '#000000', css: '#111111' },
    { set: 'set', token: 'color.new', penpot: undefined, css: '#222222' },
    { set: 'set', token: 'color.gone', penpot: '#000000', css: undefined },
  ]);
  assert.throws(() => compareColors({}, wanted), /no token set/);
});
