import { CLOUD } from './pixelArt';

// Pixel art the Humongous theme's CSS draws (as opposed to PixelSprite in components): sprites from
// pixelArt.ts as SVG data URIs, exposed as variables on `:root[data-skin='humongous']` and used
// from index.css. A data URI can't read CSS variables, so each is built per mode with literal
// colors.

const COLORS = {
  // The sky's daytime cloud (sky.ts): white with the ink outline.
  light: { O: '#1e1430', W: '#ffffff' },
  // The sky's dark-mode cloud is pale, and the sidebar's text is light there, so the current
  // page's cloud is a dim night one instead, in the dark theme's dusk-violet outline.
  dark: { O: '#625596', W: '#2a2249' },
};

function svgUrl(rows: readonly string[], colors: Record<string, string>) {
  const w = Math.max(...rows.map((r) => r.length));
  const h = rows.length;
  let body = '';
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const fill = colors[row[x]];
      if (fill) body += `<rect x="${x}" y="${y}" width="1" height="1" fill="${fill}"/>`;
    }
  });
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" ` +
    `shape-rendering="crispEdges">${body}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

export function installPixelImages() {
  if (document.getElementById('pixel-images')) return;
  const css = `
:root[data-skin='humongous'] { --sprite-cloud: ${svgUrl(CLOUD, COLORS.light)}; }
:root[data-skin='humongous'][data-theme='dark'] { --sprite-cloud: ${svgUrl(CLOUD, COLORS.dark)}; }
`;
  const style = document.createElement('style');
  style.id = 'pixel-images';
  style.textContent = css;
  document.head.appendChild(style);
}
