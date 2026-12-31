import { z } from 'zod';
import { createWorkspace, renameWorkspace } from '../../services/workspaces';
import { accountProcedure, adminProcedure, router } from '../trpc';

const name = z.string().max(200);

/** The person's own workspaces come with the session (routes/auth.ts). */
export const workspaceRouter = router({
  create: accountProcedure
    .input(z.object({ name, slug: z.string().max(100), teamKey: z.string().max(10) }))
    .mutation(({ ctx, input }) => createWorkspace(ctx.account.id, input, ctx.person ?? undefined)),
  rename: adminProcedure
    .input(z.object({ name }))
    .mutation(({ ctx, input }) => renameWorkspace(input.name, ctx.actor)),
});
