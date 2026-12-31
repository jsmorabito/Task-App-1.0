import { TRPCClientError } from '@trpc/client';

/**
 * Whether what a page shows is gone, or theirs no more. Any other error while it has data is a refresh
 * that failed (the server is restarting): the page stays, or a comment being written on it would be lost.
 */
export const isGone = (error: unknown) =>
  error instanceof TRPCClientError && ['NOT_FOUND', 'FORBIDDEN'].includes(error.data?.code);

/** What a colleague (or Claude) may change while someone looks at it. */
const LIVE = new Set([
  'issue.list',
  'issue.get',
  'issue.mine',
  'project.list',
  'project.get',
  'project.nextActions',
  'projectActivity.list',
  'milestone.list',
  'initiative.list',
  'initiative.get',
]);

/** tRPC's query keys start with the procedure's path: `[['issue', 'list'], { input }]`. */
export const isLive = ([path]: readonly unknown[]) =>
  Array.isArray(path) && LIVE.has(path.join('.'));
