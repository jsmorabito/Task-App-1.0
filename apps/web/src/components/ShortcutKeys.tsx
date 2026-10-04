import { cn } from 'cn';
import { Kbd, KbdGroup } from '@/components/ui/kbd';
import type { Binding, Shortcut } from '../lib/shortcuts';
import { bindingLabels } from '../lib/useShortcut';

/** One binding as keycaps: chords as a group, sequences as `G then I`, like Linear's sheet. */
export function BindingKeys({ binding, className }: { binding: Binding; className?: string }) {
  return (
    <span className={cn('flex items-center gap-1', className)}>
      {bindingLabels(binding).map((chord, i) => (
        <span key={i} className="flex items-center gap-1">
          {i > 0 && <span className="text-xs text-muted-foreground">then</span>}
          <KbdGroup>
            {chord.map((key, j) => (
              <Kbd key={j}>{key}</Kbd>
            ))}
          </KbdGroup>
        </span>
      ))}
    </span>
  );
}

/** A shortcut's first binding, for a menu item or tooltip (`ml-auto` puts it at a menu row's end). */
export function ShortcutKeys({ shortcut, className }: { shortcut: Shortcut; className?: string }) {
  return <BindingKeys binding={shortcut.keys[0]} className={cn('ml-auto', className)} />;
}

/** A shortcut as plain text, for a tooltip that reads "New issue (C)": `⌘⇧M`, `G then I`. */
export const shortcutText = (shortcut: Shortcut) =>
  bindingLabels(shortcut.keys[0])
    .map((chord) => chord.join(''))
    .join(' then ');
