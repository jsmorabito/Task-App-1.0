import { RELEASES_URL } from '@task-app/shared/support';
import { Keyboard, LifeBuoy, LogOut, ScrollText, Settings } from 'lucide-react';
import { useRef } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { SHORTCUTS } from '../lib/shortcuts';
import { shortcutText } from './ShortcutKeys';
import { TaskerOutline } from './TaskerOutline';

/** The app's own menu, at the bottom of the sidebar. `onLogOut` is missing when sign-in is off. */
export function HelpMenu({
  onShowShortcuts,
  onContactSupport,
  onLogOut,
}: {
  onShowShortcuts: () => void;
  onContactSupport: () => void;
  onLogOut?: () => void;
}) {
  const afterClose = useRef<(() => void) | null>(null);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Tasker help menu"
          className="text-muted-foreground"
        >
          <TaskerOutline className="size-6" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side="top"
        align="start"
        className="min-w-56"
        onCloseAutoFocus={(e) => {
          // What it opens waits until the menu has closed: its focus return would otherwise dismiss it.
          const next = afterClose.current;
          afterClose.current = null;
          if (!next) return;
          e.preventDefault();
          next();
        }}
      >
        <DropdownMenuItem onSelect={() => (afterClose.current = onShowShortcuts)}>
          <Keyboard /> Keyboard shortcuts
          <DropdownMenuShortcut>{shortcutText(SHORTCUTS.shortcuts)}</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to="/settings">
            <Settings /> Settings
            <DropdownMenuShortcut>{shortcutText(SHORTCUTS.goSettings)}</DropdownMenuShortcut>
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => (afterClose.current = onContactSupport)}>
          <LifeBuoy /> Contact support…
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <a href={RELEASES_URL} target="_blank" rel="noreferrer">
            <ScrollText /> Changelog
          </a>
        </DropdownMenuItem>
        {onLogOut && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onLogOut}>
              <LogOut /> Log out
              <DropdownMenuShortcut>{shortcutText(SHORTCUTS.logout)}</DropdownMenuShortcut>
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
