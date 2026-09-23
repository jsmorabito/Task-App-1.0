import { useEffect, useState } from 'react';

/** Below Tailwind's `md` breakpoint (48rem): the phone layout (see `BottomTabBar`). */
const PHONE_QUERY = '(max-width: 47.99rem)';

export function useIsPhone() {
  const [phone, setPhone] = useState(() => window.matchMedia(PHONE_QUERY).matches);
  useEffect(() => {
    const mql = window.matchMedia(PHONE_QUERY);
    const onChange = () => setPhone(mql.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);
  return phone;
}

export type VisualViewport = {
  /** How far the visual viewport is scrolled down inside the layout viewport. */
  top: number;
  /** How much of the layout viewport's bottom is hidden (keyboard, its accessory bar). */
  bottomInset: number;
  keyboardOpen: boolean;
};

function read(): VisualViewport {
  const vv = window.visualViewport;
  if (!vv) return { top: 0, bottomInset: 0, keyboardOpen: false };
  // The layout viewport. Not `innerHeight`: iOS Safari shrinks that with the keyboard too.
  const layoutHeight = document.documentElement.clientHeight;
  const bottomInset = Math.max(0, layoutHeight - vv.offsetTop - vv.height);
  return {
    top: vv.offsetTop,
    bottomInset,
    // The on-screen keyboard is the only thing that hides this much. Not `bottomInset`: iOS may
    // instead scroll the visual viewport down so that it ends at the layout viewport's bottom.
    keyboardOpen: layoutHeight - vv.height > 120,
  };
}

/**
 * The part of the page that is actually visible. iOS doesn't resize the layout viewport for the
 * on-screen keyboard, so a `bottom: 0` element ends up behind it; `bottomInset` says by how much.
 */
export function useVisualViewport() {
  const [viewport, setViewport] = useState(read);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => setViewport(read());
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
    };
  }, []);
  return viewport;
}
