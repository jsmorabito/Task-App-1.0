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
  list: adminProcedure.query(() => listPeople()),
  setRole: adminProcedure
    .input(byId.extend({ role }))
    .mutation(({ input }) => setRole(input.id, input.role)),
  deactivate: adminProcedure
    .input(byId)
    .mutation(({ ctx, input }) => deactivate(input.id, ctx.user)),
  reactivate: adminProcedure.input(byId).mutation(({ input }) => reactivate(input.id)),
  invites: adminProcedure.query(() => listInvites()),
  /** Returns the link's token, this once. */
  invite: linkProcedure
    .input(z.object({ email: z.email().max(254), role }))
    .mutation(({ ctx, input }) => createInvite(ctx.user, input)),
  revokeInvite: adminProcedure.input(byId).mutation(({ input }) => revokeInvite(input.id)),
  resetLink: linkProcedure
    .input(byId)
    .mutation(({ ctx, input }) => createReset(ctx.user, input.id)),
});
