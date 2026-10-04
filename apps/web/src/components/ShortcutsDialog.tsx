import { Search } from 'lucide-react';
import { useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { SHORTCUT_GROUPS, type Shortcut } from '../lib/shortcuts';
import { bindingLabels } from '../lib/useShortcut';
import { BindingKeys } from './ShortcutKeys';

/** Whether a row matches the search: its label, its group, or how its keys are written. */
function matches(shortcut: Shortcut, group: string, query: string) {
  const keys = shortcut.keys.flatMap((b) => bindingLabels(b).flat());
  const haystack = [shortcut.label, group, ...keys, ...(shortcut.keywords ?? [])]
    .join(' ')
    .toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => haystack.includes(word));
}

/**
 * Linear's keyboard shortcuts panel (`?` or ⌘/): a sheet down the right edge with a search field,
 * listing `SHORTCUT_GROUPS`. Sequences read "G then I"; alternatives are listed side by side.
 */
export function ShortcutsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [query, setQuery] = useState('');
  const q = query.trim();
  const groups = SHORTCUT_GROUPS.map((group) => ({
    ...group,
    shortcuts: q ? group.shortcuts.filter((s) => matches(s, group.title, q)) : group.shortcuts,
  })).filter((group) => group.shortcuts.length);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setQuery('');
        onOpenChange(next);
      }}
    >
      <DialogContent className="top-2 right-2 bottom-2 left-auto flex max-w-[calc(100%-1rem)] translate-x-0 translate-y-0 flex-col gap-0 p-0 sm:max-w-md data-open:slide-in-from-right-4 data-open:zoom-in-100 data-closed:slide-out-to-right-4 data-closed:zoom-out-100">
        <div className="flex flex-col gap-3 px-5 pt-4 pb-3">
          <DialogTitle className="text-base">Keyboard shortcuts</DialogTitle>
          <DialogDescription className="sr-only">
            Every keyboard shortcut in the app.
          </DialogDescription>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search shortcuts"
              aria-label="Search shortcuts"
              className="pl-8"
            />
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-4">
          {groups.length === 0 && (
            <p className="py-6 text-center text-muted-foreground">No shortcuts found.</p>
          )}
          {groups.map((group) => (
            <section key={group.title} className="mb-5 last:mb-0">
              <h3 className="mb-1 font-medium">{group.title}</h3>
              <ul>
                {group.shortcuts.map((shortcut) => (
                  <li
                    key={shortcut.label + shortcut.keys.join()}
                    className="flex min-h-8 items-center justify-between gap-4 text-muted-foreground"
                  >
                    <span>{shortcut.label}</span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      {shortcut.keys.map((binding, i) => (
                        <span key={binding} className="flex items-center gap-1.5">
                          {i > 0 && <span className="text-xs">or</span>}
                          <BindingKeys binding={binding} />
                        </span>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
