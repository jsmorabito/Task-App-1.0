import { useQuery } from '@tanstack/react-query';
import { RotateCcw } from 'lucide-react';
import { cn } from 'cn';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { StatusIcon } from '../components/Icons';
import { Loading } from '../components/Loading';
import { formatPurgeDate, useTrashActions } from '../components/TrashedBanner';
import { formatMonthDay, toISODate } from '../lib/dates';
import { useTabTitle } from '../lib/tabs';
import { useTRPC } from '../lib/trpc';
import { useIsPhone } from '../lib/useViewport';

/**
 * Deleted issues, newest first. Each one can be restored as it was, or deleted for good; the
 * server deletes it for good by itself once its date comes (services/trash-runtime.ts).
 */
export function TrashPage() {
  const trpc = useTRPC();
  const phone = useIsPhone();
  const { data: issues, isPending, error } = useQuery(trpc.issue.trash.queryOptions());
  const { restore, purge, pending } = useTrashActions();
  useTabTitle('Trash');

  return (
    <div>
      {phone ? (
        <header className="sticky top-0 z-10 bg-background/80 px-4 pt-3 pb-2 backdrop-blur-xl">
          <h1 className="text-3xl font-bold tracking-tight">Trash</h1>
        </header>
      ) : (
        <header className="sticky top-0 z-10 flex h-10 items-center gap-3 border-b border-border bg-background/90 px-4 backdrop-blur">
          <h1 className="flex-1 text-sm font-medium">Trash</h1>
        </header>
      )}

      {error && (
        <p className="p-4 text-sm text-destructive">Couldn't load the trash: {error.message}</p>
      )}
      {isPending && <Loading />}
      {issues?.length === 0 && (
        <p className="p-4 text-sm text-muted-foreground">
          The trash is empty. Deleted issues stay here for a while, so they can be restored.
        </p>
      )}
      {!!issues?.length && (
        <p className="px-4 py-2 text-xs text-muted-foreground">
          Each issue is deleted for good on the date shown.
        </p>
      )}

      {issues?.map((issue) => (
        <div
          key={issue.id}
          className={cn(
            'flex items-center gap-2 border-b border-border/60 px-4',
            phone ? 'h-14 text-base' : 'h-9 hover:bg-accent',
          )}
        >
          <Link
            to={`/issue/${issue.identifier}`}
            className="flex h-full min-w-0 flex-1 items-center gap-3"
          >
            <StatusIcon type={issue.state.type} />
            <span className="shrink-0 font-mono text-xs text-muted-foreground">
              {issue.identifier}
            </span>
            <span className="min-w-0 flex-1 truncate">{issue.title}</span>
            {!phone && (
              <span
                className="shrink-0 text-xs text-muted-foreground tabular-nums"
                title={issue.deletedAt.toISOString()}
              >
                Deleted {formatMonthDay(toISODate(issue.deletedAt))}
              </span>
            )}
            <span
              className="shrink-0 text-xs text-muted-foreground tabular-nums"
              title={issue.purgeAt.toISOString()}
            >
              Until {formatPurgeDate(issue.purgeAt)}
            </span>
          </Link>
          <Button
            size={phone ? 'sm' : 'xs'}
            variant="outline"
            disabled={pending}
            onClick={() => void restore(issue.id)}
          >
            <RotateCcw /> Restore
          </Button>
          {!phone && (
            <Button
              size="xs"
              variant="ghost"
              disabled={pending}
              onClick={() => void purge(issue)}
              className="text-destructive"
            >
              Delete for good
            </Button>
          )}
        </div>
      ))}
    </div>
  );
}
