import type { LucideIcon } from 'lucide-react';
import { NAV_SPRITES, type NavIconName } from '../lib/pixelArt';
import { PixelSprite, usePixelArt } from './PixelSprite';

/** A sidebar icon: lucide normally, pixel art under the Cartoon theme. */
export function NavIcon({ icon: Icon, pixel }: { icon: LucideIcon; pixel: NavIconName }) {
  return usePixelArt() ? <PixelSprite sprite={NAV_SPRITES[pixel]} /> : <Icon size={13} />;
}
