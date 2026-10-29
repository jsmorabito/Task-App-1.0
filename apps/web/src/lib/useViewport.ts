import { useEffect, useState } from 'react';

/** A touch screen under 48rem: the phone layout (see `BottomTabBar`). Same rule as `phone:` in `index.css`. */
const PHONE_QUERY = '(max-width: 47.99rem) and (pointer: coarse) and (hover: none)';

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
  /** The visible height: the screen minus the on-screen keyboard and its accessory bar. */
  height: number;
  keyboardOpen: boolean;
};

function read(): VisualViewport {
  const vv = window.visualViewport;
  if (!vv) return { top: 0, height: window.innerHeight, keyboardOpen: false };
  return {
    top: vv.offsetTop,
    height: vv.height,
    // The on-screen keyboard is the only thing that hides this much. Compared with the layout
    // viewport, not `innerHeight`: iOS Safari shrinks that with the keyboard too.
    keyboardOpen: document.documentElement.clientHeight - vv.height > 120,
  };
}

/**
 * The part of the page that is actually visible. iOS doesn't resize the layout viewport for the
 * on-screen keyboard, so a `bottom: 0` element ends up behind it; sizing to this keeps it above.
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
