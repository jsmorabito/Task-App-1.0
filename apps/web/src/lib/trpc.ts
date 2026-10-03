import type { AppRouter } from '@task-app/server/trpc';
import type { inferRouterInputs, inferRouterOutputs } from '@trpc/server';
import { createTRPCContext } from '@trpc/tanstack-react-query';

// Types flow from the server's router — no codegen, no hand-written API types.
export const { TRPCProvider, useTRPC, useTRPCClient } = createTRPCContext<AppRouter>();

export type RouterInputs = inferRouterInputs<AppRouter>;
export type RouterOutputs = inferRouterOutputs<AppRouter>;
export type IssueListItem = RouterOutputs['issue']['list'][number];
export type IssueDetail = RouterOutputs['issue']['get'];
export type InboxItem = RouterOutputs['inbox']['list'][number];
export type ProjectListItem = RouterOutputs['project']['list'][number];
export type ProjectDetail = RouterOutputs['project']['get'];
export type NextActionRow = RouterOutputs['project']['nextActions'][number];
export type MilestoneListItem = RouterOutputs['milestone']['list'][number];
export type RecurringIssueListItem = RouterOutputs['recurringIssue']['list'][number];
export type FavoriteItem = RouterOutputs['favorite']['list']['favorites'][number];
export type ProjectActivityEntry = RouterOutputs['projectActivity']['list'][number];
