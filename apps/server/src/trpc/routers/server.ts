import { z } from 'zod';
import { createResetEverywhere } from '../../services/invites';
import {
  serverOverviewEverywhere,
  suspendEverywhere,
  unsuspendEverywhere,
} from '../../services/server-admin';
import { router, serverOwnerProcedure } from '../trpc';

const byId = z.object({ id: z.uuid() });

/** Settings → Server: every workspace and account, without what is in them. */
export const serverRouter = router({
  overview: serverOwnerProcedure.query(() => serverOverviewEverywhere()),
  suspend: serverOwnerProcedure.input(byId).mutation(({ input }) => suspendEverywhere(input.id)),
  restore: serverOwnerProcedure.input(byId).mutation(({ input }) => unsuspendEverywhere(input.id)),
  /** Returns the link's token, this once. */
  resetLink: serverOwnerProcedure
    .input(byId)
    .mutation(({ ctx, input }) => createResetEverywhere(ctx.person, input.id)),
});
