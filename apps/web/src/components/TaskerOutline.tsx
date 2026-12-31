import { useId } from 'react';

const CHECK = 'M190 288L214 258L248 290L404 60L450 88L264 340L240 340Z';
const MOON = 'M118 62A38 38 0 1 0 152 116A31 31 0 1 1 118 62Z';
const STAR = 'M0-16Q2-2 16 0Q2 2 0 16Q-2 2-16 0Q-2-2 0-16Z';
/** Where they sit in the ring: the moon on its corner, the star on its top edge. */
const MOON_AT = 'translate(137 153) scale(0.68) translate(-119 -100)';
const STAR_AT = 'translate(252 132) scale(2.2)';

/** Hovered, focused by keyboard, or its menu open. Literal classes, so Tailwind finds them. */
const RING_CLASS =
  'transition-[stroke] duration-200 group-hover/button:stroke-primary group-focus-visible/button:stroke-primary group-aria-expanded/button:stroke-primary';
const CHECK_CLASS =
  'fill-transparent transition-[stroke,fill] duration-200 group-hover/button:fill-destructive group-hover/button:stroke-destructive group-focus-visible/button:fill-destructive group-focus-visible/button:stroke-destructive group-aria-expanded/button:fill-destructive group-aria-expanded/button:stroke-destructive motion-safe:group-hover/button:animate-draw motion-safe:group-focus-visible/button:animate-draw';
/** In Console every token is the same color, so there the moon and star stay cut out. */
const SKY_CLASS =
  'fill-transparent transition-[fill] duration-300 group-hover/button:fill-started group-focus-visible/button:fill-started group-aria-expanded/button:fill-started in-data-crt:fill-transparent!';

/**
 * The Tasker logo (`public/logo.svg`) as a one-color icon in the text color, for places where the
 * full picture is too loud: its frame as a thick ring, the moon and star cut out of it, and the
 * check breaking through. Inside a `group/button` (any `Button`), hovering, keyboard focus or an
 * open menu colors it in like the logo, from the theme's tokens.
 */
export function TaskerOutline({ className }: { className?: string }) {
  const cutouts = useId();
  return (
    <svg viewBox="62 34 424 424" fill="none" aria-hidden className={className}>
      <mask id={cutouts} maskUnits="userSpaceOnUse" x="0" y="0" width="512" height="512">
        {/* In a mask, white is kept and black is cut: these aren't theme colors. */}
        <rect width="512" height="512" fill="white" />
        <g fill="black">
          <path d={CHECK} stroke="black" strokeWidth={62} strokeLinejoin="round" />
          <path d={MOON} transform={MOON_AT} />
          <path d={STAR} transform={STAR_AT} />
        </g>
      </mask>
      <g transform="rotate(-5 256 272)" stroke="currentColor" strokeLinejoin="round">
        <g mask={`url(#${cutouts})`}>
          <rect
            x="116"
            y="132"
            width="280"
            height="280"
            rx="62"
            strokeWidth={80}
            className={RING_CLASS}
          />
        </g>
        <g stroke="none">
          <path d={MOON} transform={MOON_AT} className={SKY_CLASS} />
          <path d={STAR} transform={STAR_AT} className={SKY_CLASS} />
        </g>
        <path d={CHECK} strokeWidth={26} pathLength={1} className={CHECK_CLASS} />
      </g>
    </svg>
  );
}
