import { z } from 'zod';
import { deleteWorkspace } from '../../services/delete-workspace';
import { createWorkspace, renameWorkspace, setWorkspaceImage } from '../../services/workspaces';
import { accountProcedure, adminProcedure, router, sessionProcedure } from '../trpc';

const name = z.string().max(200);

/** The person's own workspaces come with the session (routes/auth.ts). */
export const workspaceRouter = router({
  create: accountProcedure
    .input(z.object({ name, slug: z.string().max(100), teamKey: z.string().max(10) }))
    .mutation(({ ctx, input }) => createWorkspace(ctx.account.id, input, ctx.person ?? undefined)),
  rename: adminProcedure
    .input(z.object({ name }))
    .mutation(({ ctx, input }) => renameWorkspace(input.name, ctx.actor)),
  setImage: adminProcedure
    .input(z.object({ image: z.string().nullable() }))
    .mutation(({ ctx, input }) => setWorkspaceImage(input.image, ctx.actor)),
  /** The one the request is in, for good; the service lets only its owner. `name`: its name, typed again. */
  delete: sessionProcedure
    .input(z.object({ name }))
    .mutation(({ ctx, input }) => deleteWorkspace(input.name, ctx.person)),
});
