import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Kbd, KbdGroup } from '@/components/ui/kbd';
import { MOD, SHORTCUT_GROUPS } from '../lib/shortcuts';
import { modKeyLabel } from '../lib/useModHotkey';

/** The `?` sheet: every keyboard shortcut in the app, from `SHORTCUT_GROUPS`. */
export function ShortcutsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const mod = modKeyLabel();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-4 sm:max-w-md">
        <DialogTitle>Keyboard shortcuts</DialogTitle>
        <DialogDescription className="sr-only">
          Every keyboard shortcut in the app.
        </DialogDescription>
        {SHORTCUT_GROUPS.map((group) => (
          <section key={group.title}>
            <h3 className="mb-1 text-xs font-medium text-muted-foreground">{group.title}</h3>
            <ul>
              {group.shortcuts.map((shortcut) => (
                <li key={shortcut.label} className="flex h-8 items-center justify-between gap-4">
                  <span>{shortcut.label}</span>
                  <span className="flex items-center gap-1.5">
                    {shortcut.keys.map((chord, i) => (
                      <span key={chord.join('+')} className="flex items-center gap-1.5">
                        {i > 0 && <span className="text-xs text-muted-foreground">or</span>}
                        <KbdGroup>
                          {chord.map((key) => (
                            <Kbd key={key}>{key === MOD ? mod : key}</Kbd>
                          ))}
                        </KbdGroup>
                      </span>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </DialogContent>
    </Dialog>
  );
}
