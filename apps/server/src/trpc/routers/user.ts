import { z } from 'zod';
import { authEnabled } from '../../env';
import { BadRequestError } from '../../services/errors';
import { createInvite, createReset, listInvites, revokeInvite } from '../../services/invites';
import { deactivate, listPeople, reactivate, setRole } from '../../services/users';
import { adminProcedure, router } from '../trpc';

const role = z.enum(['admin', 'member']);
const byId = z.object({ id: z.uuid() });

// Links lead to a sign-in, so they mean nothing on a server that has none.
const linkProcedure = adminProcedure.use(({ next }) => {
  if (!authEnabled) throw new BadRequestError('Set OWNER_PASSWORD_HASH to turn on sign-in first');
  return next();
});

/** Settings → People. Signing in, joining and changing one's own password are routes/auth.ts. */
export const userRouter = router({
  list: adminProcedure.query(({ ctx }) => listPeople(ctx.actor)),
  setRole: adminProcedure
    .input(byId.extend({ role }))
    .mutation(({ ctx, input }) => setRole(input.id, input.role, ctx.actor)),
  deactivate: adminProcedure
    .input(byId)
    .mutation(({ ctx, input }) => deactivate(input.id, ctx.person)),
  reactivate: adminProcedure
    .input(byId)
    .mutation(({ ctx, input }) => reactivate(input.id, ctx.actor)),
  invites: adminProcedure.query(({ ctx }) => listInvites(ctx.actor)),
  /** Returns the link's token, this once. */
  invite: linkProcedure
    .input(z.object({ email: z.email().max(254), role }))
    .mutation(({ ctx, input }) => createInvite(ctx.person, input)),
  revokeInvite: adminProcedure
    .input(byId)
    .mutation(({ ctx, input }) => revokeInvite(input.id, ctx.actor)),
  resetLink: linkProcedure
    .input(byId)
    .mutation(({ ctx, input }) => createReset(ctx.person, input.id)),
});
