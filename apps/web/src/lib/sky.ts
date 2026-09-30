// The Humongous sidebar's backdrop: sky on top, rolling hills and a field at the bottom, drawn on
// a coarse pixel grid with ink outlines. Four versions: light/dark mode × day/night. Drawing is
// deterministic (seeded), so a redraw on resize never reshuffles the stars and flowers.

type Palette = {
  ink: string;
  sky: string[]; // bands, top to horizon
  far: string;
  field: string;
  field2: string;
  tuft: string;
  wood: string;
  bloom: string[]; // flowers by day, fireflies by night
  cloud?: string;
  sun?: string;
  moon?: string;
  star?: string;
  star2?: string;
};

// Light mode keeps the upper sky pale (dark sidebar text sits on it); dark mode keeps it deep.
const PALETTES: Record<'light' | 'dark', Record<'day' | 'night', Palette>> = {
  light: {
    day: {
      ink: '#1e1430',
      sky: ['#d4eefc', '#c8e9fb', '#b8e1f8', '#a6d8f4', '#c4eafa'],
      far: '#a6da78',
      field: '#74c24c',
      field2: '#66b340',
      tuft: '#3f8a2c',
      wood: '#b1715c',
      cloud: '#ffffff',
      sun: '#f8d808',
      bloom: ['#f8d808', '#ffffff', '#e82828'],
    },
    night: {
      ink: '#1e1430',
      sky: ['#e7e2f7', '#ddd6f3', '#c9bfec', '#ab9fdc', '#8f82cf'],
      far: '#8fb79a',
      field: '#6f9f78',
      field2: '#65937a',
      tuft: '#4a7555',
      wood: '#9e6c57',
      moon: '#fffaf0',
      star: '#fff6b8',
      bloom: ['#f8d808'],
    },
  },
  dark: {
    day: {
      ink: '#05030c',
      sky: ['#16204a', '#1a275a', '#20336c', '#284483', '#30579a'],
      far: '#2f7040',
      field: '#245c30',
      field2: '#20532b',
      tuft: '#163d1e',
      wood: '#8a5a45',
      cloud: '#c9d6ee',
      sun: '#f8d808',
      bloom: ['#f8d808', '#e8e0ff', '#ff5b4f'],
    },
    night: {
      ink: '#05030c',
      sky: ['#120d2a', '#151030', '#1a1439', '#211946', '#2a2057'],
      far: '#1a3832',
      field: '#132a22',
      field2: '#11261e',
      tuft: '#0a1a13',
      wood: '#5a3a2e',
      moon: '#f3ecdc',
      star: '#f8d808',
      star2: '#f3ecdc',
      bloom: ['#f8d808'],
    },
  },
};

const SUN = ['..OOO', '.OYYYO', 'OYYYYYO', 'OYYYYYO', 'OYYYYYO', '.OYYYO', '..OOO'];
const MOON = ['..OOO', '.OMMMO', 'OMMOO', 'OMO', 'OMMOO', '.OMMMO', '..OOO'];
const CLOUD = ['...OOO', '..OWWWOOO', '.OWWWWWWWO', 'OWWWWWWWWWO', '.OOOOOOOOO'];

function random(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

type Ctx = CanvasRenderingContext2D;

function blit(c: Ctx, rows: string[], x0: number, y0: number, colors: Record<string, string>) {
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const fill = colors[row[x]];
      if (!fill) continue;
      c.fillStyle = fill;
      c.fillRect(x0 + x, y0 + y, 1, 1);
    }
  });
}

export type SkyOptions = {
  mode: 'light' | 'dark';
  time: 'day' | 'night';
  /** CSS size of the area to fill. */
  width: number;
  height: number;
  /** CSS px from the top where the content above ends; scenery stays below it. */
  clear?: number;
  /** CSS px per art pixel. */
  scale?: number;
  seed?: number;
  /** A small preview (Settings card): no fence, sun/moon high. */
  thumb?: boolean;
  /**
   * The CSS px column the scenery (sun or moon, clouds, fence) belongs in — the sidebar's, when the
   * sky fills the whole window and everything else is behind the main panel. Default: all of it.
   */
  sceneryLeft?: number;
  sceneryWidth?: number;
};

/** Draws the scene into `canvas` at one canvas pixel per art pixel; CSS scales it up (pixelated). */
export function drawSky(canvas: HTMLCanvasElement, opts: SkyOptions) {
  const S = opts.scale ?? 4;
  const w = Math.max(8, Math.ceil(opts.width / S));
  const h = Math.max(8, Math.ceil(opts.height / S));
  canvas.width = w;
  canvas.height = h;
  const c = canvas.getContext('2d');
  if (!c) return;
  const P = PALETTES[opts.mode][opts.time];
  const seed = opts.seed ?? 7;
  const rnd = random(seed);
  const night = opts.time === 'night';
  const clear = Math.ceil((opts.clear ?? 0) / S);
  const horizon = Math.min(h - 10, Math.max(Math.round(h * 0.74), clear + 24));
  const bands = P.sky;
  const bandHeight = horizon / bands.length;
  // The scenery column, in art pixels.
  const colLeft = Math.floor((opts.sceneryLeft ?? 0) / S);
  const colWidth = Math.min(w - colLeft, Math.ceil((opts.sceneryWidth ?? opts.width) / S));
  const col = (fraction: number) => colLeft + Math.round(colWidth * fraction);

  // Sky: flat bands, with a two-row checker dither between neighbours. Whole rows are one rect and
  // only the dither pixels are drawn singly: the sky can fill the whole window.
  for (let y = 0; y < horizon + 6; y++) {
    const i = Math.min(bands.length - 1, Math.floor(y / bandHeight));
    c.fillStyle = bands[i];
    c.fillRect(0, y, w, 1);
    if (i < bands.length - 1 && y - i * bandHeight >= bandHeight - 2) {
      c.fillStyle = bands[i + 1];
      for (let x = y % 2; x < w; x += 2) c.fillRect(x, y, 1, 1);
    }
  }

  // Sun or moon, clouds and bright stars sit between the content and the horizon.
  const low = opts.thumb ? 0 : clear + 2;
  const room = horizon - low;
  if (night) {
    for (let n = 0; n < (w * horizon) / 45; n++) {
      const sx = Math.floor(rnd() * w);
      const sy = Math.floor(rnd() * (horizon - 6));
      const bright = sy > low;
      const skip = rnd() < 0.85;
      if (!bright && skip) continue; // only a few faint stars behind the content
      c.fillStyle = P.star2 && rnd() < 0.4 ? P.star2 : P.star!;
      c.globalAlpha = bright ? 1 : 0.45;
      c.fillRect(sx, sy, 1, 1);
      if (bright && rnd() < 0.15) {
        c.fillRect(sx - 1, sy, 3, 1);
        c.fillRect(sx, sy - 1, 1, 3);
      }
    }
    c.globalAlpha = 1;
    const my = Math.round(opts.thumb ? horizon * 0.2 : low + room * 0.3);
    blit(c, MOON, col(0.62), my, { O: P.ink, M: P.moon! });
  } else {
    const sx = col(0.64);
    const sy = Math.round(opts.thumb ? horizon * 0.18 : low + room * 0.25);
    c.fillStyle = P.sun!;
    for (const [dx, dy] of [
      [3, -2],
      [3, 8],
      [-2, 3],
      [8, 3],
      [-1, -1],
      [7, -1],
      [-1, 7],
      [7, 7],
    ]) {
      c.fillRect(sx + dx, sy + dy, 1, 1);
    }
    blit(c, SUN, sx, sy, { O: P.ink, Y: P.sun! });
    const cy = Math.round(opts.thumb ? horizon * 0.5 : low + room * 0.45);
    blit(c, CLOUD, col(0.05), cy, { O: P.ink, W: P.cloud! });
    if (!opts.thumb && room > 26) {
      blit(c, CLOUD, col(0.55), Math.round(low + room * 0.72), {
        O: P.ink,
        W: P.cloud!,
      });
    }
  }

  // Hills: a far ridge and the near field, each outlined in ink along the top.
  const phase = seed % 10;
  const ridge = (base: number, amp: number, freq: number, fill: string, fill2?: string) => {
    const tops: number[] = [];
    for (let x = 0; x < w; x++) {
      const top = base + Math.round(amp * Math.sin(x / freq + phase));
      tops.push(top);
      c.fillStyle = fill;
      c.fillRect(x, top, 1, h - top);
      if (fill2) {
        c.fillStyle = fill2;
        for (let y = top + 3; y < h; y += 5) if ((x + y) % 2) c.fillRect(x, y, 1, 1);
      }
      c.fillStyle = P.ink;
      c.fillRect(x, top, 1, 1);
      if (x > 0 && Math.abs(tops[x - 1] - top) > 1) {
        c.fillRect(x, Math.min(top, tops[x - 1]), 1, Math.abs(tops[x - 1] - top));
      }
    }
    return tops;
  };
  ridge(horizon - 3, 2, 6, P.far);
  const near = ridge(horizon + 3, 2, 4.5, P.field, P.field2);

  // A short fence along the near field, like the one in Putt-Putt's countryside.
  if (!opts.thumb) {
    const fenceEnd = col(0.45);
    for (let fx = colLeft + 2; fx < fenceEnd; fx += 7) {
      const top = near[fx] - 5;
      c.fillStyle = P.ink;
      c.fillRect(fx - 1, top - 1, 3, 7);
      c.fillStyle = P.wood;
      c.fillRect(fx, top, 1, 5);
    }
    c.fillStyle = P.ink;
    for (let rx = colLeft + 2; rx < fenceEnd - 5; rx++) {
      c.fillRect(rx, near[rx] - 4, 1, 1);
      c.fillRect(rx, near[rx] - 2, 1, 1);
    }
  }

  // Grass tufts, then flowers (day) or fireflies (night).
  for (let t = 0; t < (w * (h - horizon)) / 28; t++) {
    const tx = Math.floor(rnd() * w);
    const ty = horizon + 6 + Math.floor(rnd() * (h - horizon - 6));
    c.fillStyle = P.tuft;
    c.fillRect(tx, ty, 1, 1);
    c.fillRect(tx + 1, ty - 1, 1, 1);
    c.fillRect(tx + 2, ty, 1, 1);
  }
  for (let b = 0; b < (w * (h - horizon)) / (night ? 60 : 55); b++) {
    const bx = Math.floor(rnd() * w);
    const by = (night ? horizon - 4 : horizon + 7) + Math.floor(rnd() * (h - horizon - 4));
    c.fillStyle = P.bloom[Math.floor(rnd() * P.bloom.length)];
    c.fillRect(bx, by, 1, 1);
  }
}
