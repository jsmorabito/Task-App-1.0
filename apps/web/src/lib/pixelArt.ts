// Pixel art for the Cartoon theme. A sprite is a grid of characters, one per pixel ('.' is
// empty), plus a palette from character to CSS color — usually a theme token, so sprites follow
// light and dark like the vector icons do. Rows may be shorter than the widest; they are padded.
// `components/PixelSprite.tsx` draws them; `pixelCursors.ts` and `sky.ts` reuse the same art.

export type Sprite = { rows: readonly string[]; colors: Readonly<Record<string, string>> };

const MUTED = 'var(--muted-foreground)';
const BG = 'var(--background)';
const CURRENT = 'currentColor';
/** Sprite outlines: always dark, like the games' ink lines (the UI's outlines are --ink-line). */
export const INK = 'var(--ink)';

const RING = ['..OOO', '.O...O', 'O.....O', 'O.....O', 'O.....O', '.O...O', '..OOO'];
const HALF = ['..OOO', '.O..FO', 'O...FFO', 'O...FFO', 'O...FFO', '.O..FO', '..OOO'];
const CHECK = ['..FFF', '.FFFFF', 'FFFFFWF', 'FWFFWFF', 'FFWWFFF', '.FFFFF', '..FFF'];
const CROSS = ['..FFF', '.FFFFF', 'FFWFWFF', 'FFFWFFF', 'FFWFWFF', '.FFFFF', '..FFF'];

// 7×7, drawn at 2× = the app's 14px icons.
export const STATUS = {
  // A ring with two opposing arrows: shape alone tells it apart (the Console theme is one color).
  triage: {
    rows: ['..OOO', '.O...O', 'O.AAAAO', 'O.....O', 'OAAAA.O', '.O...O', '..OOO'],
    colors: { O: MUTED, A: 'var(--foreground)' },
  },
  backlog: {
    rows: ['..O.O', '.O...O', '', 'O.....O', '', '.O...O', '..O.O'],
    colors: { O: MUTED },
  },
  unstarted: { rows: RING, colors: { O: MUTED } },
  started: { rows: HALF, colors: { O: 'var(--started)', F: 'var(--started)' } },
  completed: { rows: CHECK, colors: { F: 'var(--completed)', W: BG } },
  canceled: { rows: CROSS, colors: { F: MUTED, W: BG } },
} satisfies Record<string, Sprite>;

export const PROJECT_PAUSED: Sprite = {
  rows: ['..OOO', '.O...O', 'O.O.O.O', 'O.O.O.O', 'O.O.O.O', '.O...O', '..OOO'],
  colors: { O: MUTED },
};

export const URGENT: Sprite = {
  rows: ['.UUUUU', 'UUUWUUU', 'UUUWUUU', 'UUUWUUU', 'UUUUUUU', 'UUUWUUU', '.UUUUU'],
  colors: { U: 'var(--urgent)', W: BG },
};

export const NO_PRIORITY: Sprite = { rows: ['', '', '', '.O.O.O'], colors: { O: MUTED } };

/** Signal bars for high (3), medium (2) and low (1). */
export function priorityBars(filled: number): Sprite {
  const rows: string[] = [];
  for (let y = 0; y < 7; y++) {
    let row = '';
    for (let x = 0; x < 7; x++) {
      const bar = [1, 3, 5].indexOf(x);
      row += bar >= 0 && y >= [4, 2, 0][bar] ? (bar < filled ? 'F' : 'E') : '.';
    }
    rows.push(row);
  }
  return { rows, colors: { F: 'var(--foreground)', E: 'var(--border)' } };
}

const DIAMOND = ['...O', '..O.O', '.O...O', 'O.....O', '.O...O', '..O.O', '...O'];
export const MILESTONE = {
  none: { rows: DIAMOND, colors: { O: MUTED } },
  partial: {
    rows: ['...O', '..O.O', '.O.F.O', 'O.FFF.O', '.O.F.O', '..O.O', '...O'],
    colors: { O: 'var(--started)', F: 'var(--started)' },
  },
  done: {
    rows: ['...O', '..OOO', '.OOOOO', 'OOOOOOO', '.OOOOO', '..OOO', '...O'],
    colors: { O: 'var(--completed)' },
  },
} satisfies Record<string, Sprite>;

// Sidebar and settings icons, in the text color.
export const NAV = {
  // Two opposing arrows, like lucide's `ArrowRightLeft` (a team's Triage).
  triage: { rows: ['....O', 'OOOOOO', '....O', '', '..O', '.OOOOOO', '..O'] },
  // One line splitting in two, like lucide's `Split` (the workspace Triage).
  split: { rows: ['OO...OO', 'O.....O', '.O...O', '..O.O', '...O', '...O', '...O'] },
  inbox: { rows: ['.OOOOO', '.O...O', 'O.....O', 'OOO.OOO', 'O.OOO.O', 'O.....O', 'OOOOOOO'] },
  issues: { rows: ['OOOOO', 'O...O', 'O.OOOOO', 'O.O...O', 'OOO...O', '..O...O', '..OOOOO'] },
  // A calendar page with two binder rings, like lucide's `CalendarDays`.
  calendar: { rows: ['.O...O', 'OOOOOOO', 'O.....O', 'O.O.O.O', 'O.....O', 'O.O.O.O', 'OOOOOOO'] },
  // Two ticked lines, like lucide's `ListChecks`.
  checklist: { rows: ['..O', 'O.O.OOO', '.O', '', '..O', 'O.O.OOO', '.O'] },
  projects: { rows: ['.OOOOO', 'O.....O', 'OOOOOOO', 'O..O..O', 'O.....O', 'O.....O', 'OOOOOOO'] },
  // A target, like lucide's `Target` used for initiatives elsewhere.
  initiatives: { rows: ['..OOO', '.O...O', 'O..O..O', 'O.OOO.O', 'O..O..O', '.O...O', '..OOO'] },
  // Corners around a dot, like lucide's `Focus` (Issues).
  focus: { rows: ['OO...OO', 'O.....O', '..OOO', '..OOO', '..OOO', 'O.....O', 'OO...OO'] },
  sparkle: { rows: ['..O...O', '..O', '.OOO', 'OOOOO', '.OOO', '..O...O', '..O'] },
  // A bar and an arrow, like lucide's `StepForward` (Next actions).
  next: { rows: ['O.O', 'O.OO', 'O.OOO', 'O.OOOO', 'O.OOO', 'O.OO', 'O.O'] },
  settings: { rows: ['...O', '.OOOOO', '.OO.OO', 'OO...OO', '.OO.OO', '.OOOOO', '...O'] },
  // Settings pages.
  person: { rows: ['..OOO', '..OOO', '..OOO', '...O', '.OOOOO', 'OOOOOOO', 'OOOOOOO'] },
  people: { rows: ['', '.O...O', 'OOO.OOO', '.O...O', 'OOO.OOO', 'OOO.OOO'] },
  key: { rows: ['', '.OO', 'O..O', 'O..OOOO', 'O..O.O', '.OO'] },
  building: { rows: ['OOOOOOO', 'O.....O', 'O.O.O.O', 'O.....O', 'O.O.O.O', 'O.....O', 'OOO.OOO'] },
  tag: { rows: ['OOOO', 'O...O', 'O.O..O', 'O.....O', '.O...O', '..O.O', '...O'] },
  loop: { rows: ['..OOO.O', '.O...OO', 'O...OOO', '', 'OOO...O', 'OO...O', 'O.OOO'] },
  robot: { rows: ['...O', 'OOOOOOO', 'O.....O', 'O.O.O.O', 'O.....O', 'OOOOOOO', '.O...O'] },
  plug: { rows: ['.O...O', '.O...O', 'OOOOOOO', 'O.....O', '.O...O', '..OOO', '...O'] },
  server: { rows: ['OOOOOOO', 'O.O...O', 'OOOOOOO', '', 'OOOOOOO', 'O.O...O', 'OOOOOOO'] },
  sun: { rows: ['...O', '.O...O', '..OOO', 'O.OOO.O', '..OOO', '.O...O', '...O'] },
  moon: { rows: ['.OOO', 'OOO', 'OO', 'OO', 'OO....O', 'OOO..OO', '.OOOOO'] },
  monitor: { rows: ['OOOOOOO', 'O.....O', 'O.....O', 'O.....O', 'OOOOOOO', '...O', '.OOOOO'] },
} satisfies Record<string, { rows: string[] }>;

export type NavIconName = keyof typeof NAV;
export const NAV_SPRITES = {} as Record<NavIconName, Sprite>;
for (const name of Object.keys(NAV) as NavIconName[]) {
  NAV_SPRITES[name] = { rows: NAV[name].rows, colors: { O: CURRENT } };
}

// Activity avatars, 8×8.
export const AVATARS = {
  user: {
    rows: [
      '.OOOOOO',
      'OYYYYYYO',
      'OYOYYOYO',
      'OYYYYYYO',
      'OYOYYOYO',
      'OYYOOYYO',
      'OYYYYYYO',
      '.OOOOOO',
    ],
    colors: { O: INK, Y: '#f8d808' },
  },
  mcp: {
    rows: [
      '...OO',
      '...AA',
      'OOOOOOOO',
      'OWWWWWWO',
      'OWOWWOWO',
      'OWWWWWWO',
      'OWOOOOWO',
      'OOOOOOOO',
    ],
    colors: { O: INK, W: 'var(--primary)', A: 'var(--urgent)' },
  },
  obsidian: {
    rows: ['..OOOO', '.OLLDDO', 'OLLLDDDO', 'OOOOOOOO', '.OLLDDO', '..OLDO', '...OO'],
    colors: { O: INK, L: '#c7a6f5', D: '#6b3fa8' },
  },
  // Any other connector or webhook: a plug.
  connector: {
    rows: ['..O..O', '..O..O', '.OOOOOO', '.OWWWWO', '.OWWWWO', '..OWWO', '...OO', '...OO'],
    colors: { O: INK, W: 'var(--muted-foreground)' },
  },
} satisfies Record<string, Sprite>;

// The loading hourglass (also the busy cursor): sand in both halves and the stream between.
export const HOURGLASS_ROWS = [
  'OOOOOOOOO',
  'OBBBBBBBO',
  '.OAAAAAO',
  '.OWAAAWO',
  '..OWAWO',
  '...OAO',
  '..OWAWO',
  '.OWWAWWO',
  '.OWAAAWO',
  'ODDDDDDDO',
  'OOOOOOOOO',
];
export const HOURGLASS: Sprite = {
  rows: HOURGLASS_ROWS,
  colors: { O: INK, B: '#b1715c', D: '#704431', A: '#f8d808', W: '#fffaf0' },
};

/** A window onto the sky, for empty states: day (sun, clouds) or night (moon, stars). 40×29. */
export function windowScene(night: boolean): Sprite {
  const W = 40;
  const H = 29;
  const g = Array.from({ length: H }, () => new Array<string>(W).fill('.'));
  const rect = (x0: number, y0: number, x1: number, y1: number, c: string) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (g[y] && x < W) g[y][x] = c;
  };
  const dots = (list: [number, number][], c: string) =>
    list.forEach(([x, y]) => rect(x, y, x, y, c));

  rect(4, 2, 35, 24, 'O');
  rect(5, 3, 34, 23, 'F');
  rect(34, 3, 34, 23, 'D');
  rect(5, 23, 34, 23, 'D');
  rect(7, 5, 32, 21, 'O');
  rect(8, 6, 31, 20, 'G');
  // Dithered toward the horizon.
  for (let y = 14; y <= 20; y++) {
    for (let x = 8; x <= 31; x++) if (y >= 17 || (x + y) % 2 === 0) g[y][x] = 'H';
  }
  if (night) {
    rect(10, 6, 14, 10, 'M');
    dots(
      [
        [10, 6],
        [14, 6],
        [10, 10],
        [14, 10],
      ],
      'G',
    );
    rect(13, 7, 14, 9, 'G');
    dots(
      [
        [24, 7],
        [30, 6],
        [23, 10],
        [29, 10],
        [10, 16],
        [15, 19],
        [26, 17],
        [30, 19],
        [16, 7],
      ],
      'S',
    );
    dots(
      [
        [27, 7],
        [26, 8],
        [27, 8],
        [28, 8],
        [27, 9],
      ],
      'S',
    );
  } else {
    rect(25, 6, 29, 10, 'Y');
    dots(
      [
        [25, 6],
        [29, 6],
        [25, 10],
        [29, 10],
      ],
      'G',
    );
    rect(10, 17, 16, 18, 'C');
    rect(11, 16, 13, 16, 'C');
    rect(10, 8, 16, 9, 'C');
    rect(12, 7, 14, 7, 'C');
    rect(24, 16, 29, 17, 'C');
    rect(25, 15, 27, 15, 'C');
  }
  // Mullions, sill, and a vine over the top-right corner.
  rect(18, 5, 21, 21, 'O');
  rect(19, 6, 20, 20, 'F');
  rect(7, 11, 32, 14, 'O');
  rect(8, 12, 31, 13, 'F');
  rect(1, 24, 38, 27, 'O');
  rect(2, 25, 37, 25, 'F');
  rect(2, 26, 37, 26, 'D');
  rect(22, 0, 23, 0, 'V');
  rect(24, 1, 37, 1, 'V');
  rect(37, 2, 37, 7, 'V');
  rect(36, 8, 36, 12, 'V');
  rect(37, 13, 37, 18, 'V');
  rect(38, 19, 38, 23, 'V');
  dots(
    [
      [27, 0],
      [28, 0],
      [33, 0],
      [38, 4],
      [39, 4],
      [38, 5],
      [35, 9],
      [34, 10],
      [35, 10],
      [38, 15],
      [39, 14],
      [39, 21],
    ],
    'L',
  );
  return {
    rows: g.map((row) => row.join('')),
    colors: {
      O: INK,
      F: '#b1715c',
      D: '#704431',
      V: '#2f6b58',
      L: '#58a877',
      G: night ? '#0c0838' : '#5fb4ec',
      H: night ? '#2b2270' : '#a9dcf7',
      M: '#f3ecdc',
      S: '#f8d808',
      Y: '#f8d808',
      C: '#ffffff',
    },
  };
}

// Cursors, after the games' chunky white arrow and glove. `Y` is the cuff (the brand color).
export type CursorName = 'arrow' | 'hand' | 'fist' | 'text' | 'busy';
export const CURSORS: Record<CursorName, { rows: readonly string[]; hot: [number, number] }> = {
  arrow: {
    hot: [1, 1],
    rows: [
      'O',
      'OO',
      'OWO',
      'OWWO',
      'OWWWO',
      'OWWWWO',
      'OWWWWWO',
      'OWWWWWWO',
      'OWWWWWWWO',
      'OWWWWWWWWO',
      'OWWWWWWWWWO',
      'OWWWWWWOOOO',
      'OWWWOWWO',
      'OWWOOWWO',
      'OWO..OWWO',
      'OO...OWWO',
      'O.....OWWO',
      '......OWWO',
      '.......OO',
    ],
  },
  hand: {
    hot: [6, 1],
    rows: [
      '......OO',
      '.....OWWO',
      '.....OWWO',
      '.....OWWO',
      '.....OWWOOO',
      '.....OWWOWWOOO',
      '.OO..OWWOWWOWWOO',
      'OWWO.OWWWWWWWWWO',
      'OWWWOOWWWWWWWWWO',
      '.OWWWWWWWWWWWWWO',
      '..OWWWWWWWWWWWWO',
      '..OWWWWWWWWWWWO',
      '...OWWWWWWWWWWO',
      '...OWWWWWWWWWO',
      '....OWWWWWWWWO',
      '....OYYYYYYYYO',
      '....OOOOOOOOOO',
    ],
  },
  fist: {
    hot: [8, 6],
    rows: [
      '...OO.OO.OO',
      '..OWWOWWOWWOO',
      '..OWWOWWOWWOWO',
      '.OOWWWWWWWWOWWO',
      'OWWOWWWWWWWWWWO',
      'OWWWWWWWWWWWWWO',
      '.OWWWWWWWWWWWWO',
      '..OWWWWWWWWWWO',
      '..OWWWWWWWWWWO',
      '...OWWWWWWWWO',
      '...OYYYYYYYYO',
      '...OOOOOOOOOO',
    ],
  },
  text: {
    hot: [3, 8],
    rows: [
      'OOO.OOO',
      'OWWOWWO',
      '.OOWOO',
      '..OWO',
      '..OWO',
      '..OWO',
      '..OWO',
      '..OWO',
      '..OWO',
      '..OWO',
      '..OWO',
      '..OWO',
      '..OWO',
      '.OOWOO',
      'OWWOWWO',
      'OOO.OOO',
    ],
  },
  busy: { hot: [4, 5], rows: HOURGLASS_ROWS },
};

/** The sky's cloud (`sky.ts`), also drawn 3× behind the sidebar's current page (`pixelImages.ts`).
 * O outline, W fill. */
export const CLOUD = ['...OOO', '..OWWWOOO', '.OWWWWWWWO', 'OWWWWWWWWWO', '.OOOOOOOOO'];
