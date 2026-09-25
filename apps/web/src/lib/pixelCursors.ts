import { CURSORS, type CursorName } from './pixelArt';

// The Humongous theme's pixel cursors, built from the sprites in pixelArt.ts as SVG data URIs
// (crisp at any display density) and installed as one stylesheet scoped to
// `:root[data-skin='humongous']`, so the other themes keep the system cursors.
//
// A cursor can't be read back in CSS, so each keyword is mapped by selector: the element kinds
// that get a pointer or text cursor, plus Tailwind's `cursor-*` classes. The sheet is not in a
// cascade layer, so it wins over those (layered) utilities.

const SCALE = 2;

const COLORS = {
  light: { O: '#1e1430', W: '#ffffff', Y: '#8a3fa8', B: '#b1715c', D: '#704431', A: '#f8d808' },
  dark: { O: '#05030c', W: '#fffaf0', Y: '#7fe0c4', B: '#b1715c', D: '#704431', A: '#f8d808' },
};

function svgUrl(rows: readonly string[], colors: Record<string, string>) {
  const w = Math.max(...rows.map((r) => r.length));
  const h = rows.length;
  let shadow = '';
  let body = '';
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const fill = colors[row[x]];
      if (!fill) continue;
      // A one-pixel drop shadow down and to the right, like the games' cursors.
      shadow += `<rect x="${x + 1}" y="${y + 1}" width="1" height="1"/>`;
      body += `<rect x="${x}" y="${y}" width="1" height="1" fill="${fill}"/>`;
    }
  });
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${(w + 1) * SCALE}" height="${(h + 1) * SCALE}" ` +
    `viewBox="0 0 ${w + 1} ${h + 1}" shape-rendering="crispEdges">` +
    `<g fill="#000" fill-opacity=".35">${shadow}</g>${body}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

const HAND = [
  'a[href]',
  'button:not(:disabled)',
  'summary',
  'label',
  '[role="button"]',
  '[role="option"]',
  '[role="menuitem"]',
  '[role="menuitemradio"]',
  '[role="menuitemcheckbox"]',
  '[role="tab"]',
  '[role="radio"]',
  '[role="checkbox"]',
  '[role="switch"]',
  '.cursor-pointer',
  '.cursor-grab',
];
const TEXT = [
  'input:not([type="checkbox"], [type="radio"], [type="range"], [type="color"], [type="file"], [type="button"], [type="submit"], [type="date"], [type="time"])',
  'textarea',
  '[contenteditable="true"]',
  '[contenteditable=""]',
  '.cursor-text',
];
const FIST = ['.cursor-grabbing', '.cursor-grab:active', '.active\\:cursor-grabbing:active'];
const BUSY = ['[aria-busy="true"]', '.cursor-wait', '.cursor-progress'];
const NOT_ALLOWED = [':disabled', '[aria-disabled="true"]', '.cursor-not-allowed'];

// Selectors cover the element and everything inside it (a button's icon and label, too), since
// the base rule sets the arrow on every element rather than letting it inherit.
const scoped = (list: string[]) => {
  const is = `:root[data-skin='humongous'] :is(${list.join(', ')})`;
  return `${is}, ${is} *`;
};

export function installPixelCursors() {
  if (document.getElementById('pixel-cursors')) return;
  const vars = (mode: 'light' | 'dark') =>
    (Object.keys(CURSORS) as CursorName[])
      .map((name) => {
        const { rows, hot } = CURSORS[name];
        return `--cursor-${name}: ${svgUrl(rows, COLORS[mode])} ${hot[0] * SCALE} ${hot[1] * SCALE};`;
      })
      .join('\n');
  const css = `
:root[data-skin='humongous'] { ${vars('light')} }
:root[data-skin='humongous'][data-theme='dark'] { ${vars('dark')} }
:root[data-skin='humongous'] * { cursor: var(--cursor-arrow), default; }
${scoped(HAND)} { cursor: var(--cursor-hand), pointer; }
${scoped(TEXT)} { cursor: var(--cursor-text), text; }
${scoped(FIST)} { cursor: var(--cursor-fist), grabbing; }
${scoped(BUSY)} { cursor: var(--cursor-busy), progress; }
${scoped(NOT_ALLOWED)} { cursor: not-allowed; }
`;
  const style = document.createElement('style');
  style.id = 'pixel-cursors';
  style.textContent = css;
  document.head.appendChild(style);
}
