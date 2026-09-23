import { useEffect, useState } from 'react';

type RGBA = [number, number, number, number];

function parseHex(hex: string): RGBA | undefined {
  const m = hex.trim().match(/^#([0-9a-f]{3,8})$/i);
  if (!m) return undefined;
  let h = m[1]!;
  if (h.length <= 4) h = [...h].map((c) => c + c).join('');
  const n = (i: number) => parseInt(h.slice(i, i + 2), 16);
  return [n(0), n(2), n(4), h.length === 8 ? n(6) / 255 : 1];
}

/** `--background` as seen through `--scrim`, as one opaque color. */
function dimmedBackground(): string | undefined {
  const css = getComputedStyle(document.documentElement);
  const bg = parseHex(css.getPropertyValue('--background'));
  const scrim = parseHex(css.getPropertyValue('--scrim'));
  if (!bg || !scrim) return undefined;
  const a = scrim[3];
  const mix = (i: number) => Math.round(bg[i]! * (1 - a) + scrim[i]! * a);
  return `rgb(${mix(0)}, ${mix(1)}, ${mix(2)})`;
}

/**
 * While a full-screen dialog is up, dim the phone's status bar to match its backdrop. iOS paints
 * the status bar area itself, in a color it takes from the page — never from a translucent
 * overlay — so without this the notch stays at the undimmed page color. Standalone web apps (and
 * older Safari) read `<meta name="theme-color">`; Safari 26 instead samples a solid fixed element
 * along the top edge, so the returned color is also meant for a band under the notch.
 */
export function useDimmedStatusBar(): string | undefined {
  const [color] = useState(dimmedBackground);
  useEffect(() => {
    if (!color) return;
    const meta = document.createElement('meta');
    meta.name = 'theme-color';
    meta.content = color;
    document.head.append(meta);
    return () => meta.remove();
  }, [color]);
  return color;
}
