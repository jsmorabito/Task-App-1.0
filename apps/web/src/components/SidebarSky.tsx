import { cn } from 'cn';
import { useEffect, useRef } from 'react';
import { drawSky } from '../lib/sky';
import { useResolvedTheme, useSkyTime } from '../lib/theme';

/**
 * The Humongous sidebar's sky-and-field backdrop. Fills its parent (which must be positioned and
 * `isolate`, so the canvas's z-index -1 stays inside it). Scenery is kept below the parent's
 * `[data-sky-clear]` element — the nav — so no sun or star sits behind text.
 */
export function SidebarSky({ className }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const mode = useResolvedTheme();
  const time = useSkyTime();

  useEffect(() => {
    const canvas = ref.current;
    const parent = canvas?.parentElement;
    if (!canvas || !parent) return;
    const draw = () => {
      const box = parent.getBoundingClientRect();
      const content = parent.querySelector('[data-sky-clear]');
      const clear = content ? content.getBoundingClientRect().bottom - box.top : 0;
      drawSky(canvas, { mode, time, width: box.width, height: box.height, clear });
    };
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(parent);
    const content = parent.querySelector('[data-sky-clear]');
    if (content) observer.observe(content);
    return () => observer.disconnect();
  }, [mode, time]);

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
