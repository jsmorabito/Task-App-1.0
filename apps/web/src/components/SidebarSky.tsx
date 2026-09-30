import { cn } from 'cn';
import { useEffect, useRef } from 'react';
import { drawSky } from '../lib/sky';
import { useResolvedTheme, useSkyTime } from '../lib/theme';

/**
 * The Humongous sky-and-field backdrop. Fills its parent (which must be positioned and `isolate`,
 * so the canvas's z-index -1 stays inside it): the app frame for the pinned sidebar — sky in the
 * gutters around the main panel, grass below it — or the floating sidebar itself.
 *
 * Scenery is kept below the `clear` element (the sidebar's nav) so no sun or star sits behind
 * text, and the sun or moon, clouds and fence stay in the `scenery` element's column (the
 * sidebar), since anywhere else they would be hidden behind the main panel. Both are selectors
 * within the parent; remount (`key`) when those elements come or go.
 */
export function SidebarSky({
  className,
  clear = '[data-sky-clear]',
  scenery,
}: {
  className?: string;
  clear?: string;
  scenery?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const mode = useResolvedTheme();
  const time = useSkyTime();

  useEffect(() => {
    const canvas = ref.current;
    const parent = canvas?.parentElement;
    if (!canvas || !parent) return;
    const clearEl = parent.querySelector(clear);
    const sceneryEl = scenery ? parent.querySelector(scenery) : null;
    const draw = () => {
      const box = parent.getBoundingClientRect();
      const column = sceneryEl?.getBoundingClientRect();
      drawSky(canvas, {
        mode,
        time,
        width: box.width,
        height: box.height,
        clear: clearEl ? clearEl.getBoundingClientRect().bottom - box.top : 0,
        sceneryLeft: column ? column.left - box.left : undefined,
        sceneryWidth: column?.width,
      });
    };
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(parent);
    if (clearEl) observer.observe(clearEl);
    if (sceneryEl) observer.observe(sceneryEl);
    return () => observer.disconnect();
  }, [mode, time, clear, scenery]);

  return (
    <canvas
      ref={ref}
      aria-hidden
      className={cn(
        'pointer-events-none absolute inset-0 -z-10 size-full [image-rendering:pixelated]',
        className,
      )}
    />
  );
}

/** The same scene, small, for the theme card in Settings. */
export function SkyThumbnail({ mode, time }: { mode: 'light' | 'dark'; time: 'day' | 'night' }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const parent = canvas?.parentElement;
    if (!canvas || !parent) return;
    const draw = () => {
      const box = parent.getBoundingClientRect();
      drawSky(canvas, {
        mode,
        time,
        width: box.width,
        height: box.height,
        scale: 2,
        seed: 3,
        thumb: true,
      });
    };
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(parent);
    return () => observer.disconnect();
  }, [mode, time]);
  return <canvas ref={ref} aria-hidden className="block size-full [image-rendering:pixelated]" />;
}
