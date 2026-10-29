import { CircleCheckIcon, Copy, Link2, X } from 'lucide-react';
import { useEffect, useId, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { Kbd, KbdGroup } from '@/components/ui/kbd';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { StateType } from '../lib/meta';
import { toast } from '../lib/toast';
import { modKeyLabel } from '../lib/useShortcut';
import { StatusIcon } from './Icons';

type CreatedIssue = { identifier: string; title: string; state: { type: StateType } };

/** Linear's "Issue created" toast: the issue, a link to it, and on hover copy actions plus ⌘⌥O. */
export function toastIssueCreated(issue: CreatedIssue) {
  toast.custom((id) => <IssueCreatedToast toastId={id} issue={issue} />, { duration: 8000 });
}

// Toasts stack; ⌘⌥O opens the newest one's issue, so only the last mounted listens.
const listeners: string[] = [];

const apple = modKeyLabel() === '⌘';

function IssueCreatedToast({ toastId, issue }: { toastId: string | number; issue: CreatedIssue }) {
  const navigate = useNavigate();
  const key = useId();
  const path = `/issue/${issue.identifier}`;

  const open = () => {
    toast.dismiss(toastId);
    navigate(path);
  };

  useEffect(() => {
    listeners.push(key);
    const onKeyDown = (e: KeyboardEvent) => {
      if (listeners.at(-1) !== key) return;
      // ⌘⌥O on Apple, Ctrl+Alt+O elsewhere — but not AltGr+O, which types a letter on some
      // layouts (Polish "ó") and arrives as Ctrl+Alt.
      const mod = apple ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
      if (!mod || !e.altKey || e.shiftKey || e.getModifierState?.('AltGraph')) return;
      // ⌥O types "ø" on a Mac, so match the physical key (the key name covers other layouts).
      if (e.code !== 'KeyO' && e.key.toLowerCase() !== 'o') return;
      e.preventDefault();
      open();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      listeners.splice(listeners.indexOf(key), 1);
    };
    // `open` is rebuilt every render; it only depends on the toast and the path.
  }, [key, toastId, path]);

  const copy = (text: string, what: string) =>
    navigator.clipboard.writeText(text).then(
      () => toast(`Copied ${what}`),
      () => toast.error(`Couldn't copy ${what}`),
    );

  return (
    <div className="group/toast relative w-(--width) rounded-lg border border-border bg-popover p-3 text-sm text-popover-foreground shadow-lg">
      <div className="pointer-events-none absolute top-1/2 right-full mr-2 hidden -translate-y-1/2 items-center gap-2 rounded-md border border-border bg-popover px-2 py-1 text-xs whitespace-nowrap opacity-0 shadow-md transition-opacity group-hover/toast:opacity-100 desk:flex">
        Open toast link
        <KbdGroup>
          <Kbd>{modKeyLabel()}</Kbd>
          <Kbd>{apple ? '⌥' : 'Alt'}</Kbd>
          <Kbd>O</Kbd>
        </KbdGroup>
      </div>

      <div className="flex items-center gap-2">
        <CircleCheckIcon className="size-4 shrink-0 text-completed" />
        <span className="flex-1 font-medium">Issue created</span>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Dismiss"
          onClick={() => toast.dismiss(toastId)}
        >
          <X />
        </Button>
      </div>
      <div className="mt-1.5 flex min-w-0 items-center gap-2 pl-6">
        <StatusIcon type={issue.state.type} />
        <span className="truncate">
          {issue.identifier} – {issue.title}
        </span>
      </div>
      <div className="mt-1.5 flex items-center gap-1 pl-6">
        <Button variant="link" size="xs" className="-ml-2 px-2" onClick={open}>
          View issue
        </Button>
        <div className="ml-auto flex gap-0.5 opacity-0 transition-opacity group-focus-within/toast:opacity-100 group-hover/toast:opacity-100 phone:opacity-100">
          <ToastAction
            label="Copy link"
            onClick={() => copy(new URL(path, window.location.origin).href, 'link')}
          >
            <Link2 />
          </ToastAction>
          <ToastAction label="Copy ID" onClick={() => copy(issue.identifier, 'ID')}>
            <Copy />
          </ToastAction>
        </div>
      </div>
    </div>
  );
}

function ToastAction({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon-xs" aria-label={label} onClick={onClick}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
