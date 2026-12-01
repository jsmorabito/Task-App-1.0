import { useQuery } from '@tanstack/react-query';
import { useTRPC } from './trpc';

/**
 * Waiting triage issues (not snoozed) per team and in all, plus which queues exist, for the
 * sidebar. Polled like the inbox count: triage issues come from other processes (MCP, webhooks).
 */
export function useTriageCounts() {
  const trpc = useTRPC();
  const { data } = useQuery(
    trpc.triage.counts.queryOptions(undefined, { refetchInterval: 60_000 }),
  );
  return data;
}
