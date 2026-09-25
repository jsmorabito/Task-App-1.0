import { cn } from 'cn';
import { useThemeName } from '../lib/theme';
import type { Sprite } from '../lib/pixelArt';

type Run = { x: number; y: number; w: number; fill: string };

// Each sprite's pixels, merged into horizontal runs of one color (a row of 7 is one rect, not 7).
const runsCache = new WeakMap<Sprite, { runs: Run[]; width: number; height: number }>();

function layout(sprite: Sprite) {
  const cached = runsCache.get(sprite);
  if (cached) return cached;
  const width = Math.max(...sprite.rows.map((row) => row.length));
  const runs: Run[] = [];
  sprite.rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const fill = sprite.colors[row[x]];
      if (!fill) {
        x++;
        continue;
      }
      const start = x;
      while (x < row.length && row[x] === row[start]) x++;
      runs.push({ x: start, y, w: x - start, fill });
    }
  });
  const result = { runs, width, height: sprite.rows.length };
  runsCache.set(sprite, result);
  return result;
}

/**
 * A pixel-art sprite as crisp SVG, `scale` screen pixels per art pixel (2 = the app's 14px icons
 * for a 7×7 sprite). Pass `label` for a meaningful image; otherwise it is decorative.
 */
export function PixelSprite({
  sprite,
  scale = 2,
  label,
  className,
}: {
  sprite: Sprite;
  scale?: number;
  label?: string;
  className?: string;
}) {
  const { runs, width, height } = layout(sprite);
  return (
    <svg
      width={width * scale}
      height={height * scale}
      viewBox={`0 0 ${width} ${height}`}
      shapeRendering="crispEdges"
      className={cn('shrink-0', className)}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {runs.map((run, i) => (
        <rect key={i} x={run.x} y={run.y} width={run.w} height={1} fill={run.fill} />
      ))}
    </svg>
  );
}

/** True while the Humongous theme is on: components swap their icons for pixel art. */
export const usePixelArt = () => useThemeName() === 'humongous';
