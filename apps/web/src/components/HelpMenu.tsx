import { Keyboard, LogOut, Settings } from 'lucide-react';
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
  onLogOut,
}: {
  onShowShortcuts: () => void;
  onLogOut?: () => void;
}) {
  const openShortcuts = useRef(false);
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
          // The panel opens once the menu has closed: its focus return would otherwise dismiss it.
          if (!openShortcuts.current) return;
          openShortcuts.current = false;
          e.preventDefault();
          onShowShortcuts();
        }}
      >
        <DropdownMenuItem onSelect={() => (openShortcuts.current = true)}>
          <Keyboard /> Keyboard shortcuts
          <DropdownMenuShortcut>{shortcutText(SHORTCUTS.shortcuts)}</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to="/settings">
            <Settings /> Settings
            <DropdownMenuShortcut>{shortcutText(SHORTCUTS.goSettings)}</DropdownMenuShortcut>
          </Link>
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
