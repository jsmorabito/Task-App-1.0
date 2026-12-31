import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Bell, BellOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { SHORTCUTS } from '../lib/shortcuts';
import { useTRPC, type IssueDetail } from '../lib/trpc';
import { useShortcut } from '../lib/useShortcut';
import { ShortcutKeys } from './ShortcutKeys';

/** Whether the issue's activity reaches one's own inbox (creating, being assigned and commenting do it too). */
export function useSubscription(issue: IssueDetail) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const change = useMutation(
    trpc.issue.setSubscribed.mutationOptions({
      meta: { errorToast: "Couldn't change the subscription" },
      onSettled: () =>
        Promise.all([
          queryClient.invalidateQueries(trpc.issue.get.pathFilter()),
          queryClient.invalidateQueries(trpc.issue.mine.pathFilter()),
          queryClient.invalidateQueries(trpc.inbox.pathFilter()),
        ]),
    }),
  );
  // Shown at once; the refetch that follows says the same.
  const subscribed = change.isPending ? change.variables.subscribed : issue.subscribed;
  const toggle = () => change.mutate({ ref: issue.id, subscribed: !subscribed });
  return { subscribed, toggle };
}

/** Linear's Subscribe / Unsubscribe, beside the "Activity" heading. `keys`: ⇧S does it too. */
export function SubscribeControl({ issue, keys }: { issue: IssueDetail; keys: boolean }) {
  const { subscribed, toggle } = useSubscription(issue);
  useShortcut(SHORTCUTS.subscribe, toggle, { enabled: keys });
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="sm" onClick={toggle} className="text-muted-foreground">
          {subscribed ? <BellOff /> : <Bell />}
          {subscribed ? 'Unsubscribe' : 'Subscribe'}
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        {subscribed ? 'Its activity shows up in your inbox' : 'Get its activity in your inbox'}
        {keys && <ShortcutKeys shortcut={SHORTCUTS.subscribe} />}
      </TooltipContent>
    </Tooltip>
  );
}
