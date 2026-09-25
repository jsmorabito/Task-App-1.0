import { cn } from 'cn';
import { HOURGLASS } from '../lib/pixelArt';
import { PixelSprite, usePixelArt } from './PixelSprite';

/** "Loading…" for a page or list; under the Humongous theme, with a flipping pixel hourglass. */
export function Loading({ className }: { className?: string }) {
  const pixel = usePixelArt();
  return (
    <p
      aria-busy="true"
      className={cn('flex items-center gap-2 p-4 text-sm text-muted-foreground', className)}
    >
      {pixel && <PixelSprite sprite={HOURGLASS} className="motion-safe:animate-hourglass" />}
      Loading…
    </p>
  );
}
