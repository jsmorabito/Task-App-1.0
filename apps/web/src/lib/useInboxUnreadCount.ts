import { useQuery } from '@tanstack/react-query';
import { useTRPC } from './trpc';

/**
 * Unread inbox items, for the sidebar count and the phone tab's dot. Polled: inbox items come from
 * other processes (Claude over MCP, connectors), and the web app has no push channel yet.
 */
export function useInboxUnreadCount() {
  const trpc = useTRPC();
  const { data } = useQuery(
    trpc.inbox.unreadCount.queryOptions(undefined, { refetchInterval: 60_000 }),
  );
  return data ?? 0;
}
