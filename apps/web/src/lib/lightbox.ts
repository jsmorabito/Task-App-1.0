import { useSyncExternalStore } from 'react';

export type LightboxImage = { src: string; alt: string };

let shown: LightboxImage | null = null;
const listeners = new Set<() => void>();

/** Shows an image over the page (`LightboxHost`, mounted by `Layout`); null closes it. */
export function openLightbox(image: LightboxImage | null) {
  shown = image;
  for (const listener of listeners) listener();
}

export const useLightbox = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => shown,
  );
