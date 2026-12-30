import { initTRPC, TRPCError } from '@trpc/server';
import superjson from 'superjson';
import { z, ZodError } from 'zod';
import { BadRequestError, ForbiddenError, NotFoundError } from '../services/errors';
import type { Actor } from '../services/actor';
import { isAdmin, ownerUser, type SessionUser } from '../services/users';

/** `authed`: a browser session or the API token. `user`: who is signed in; null for the API token. */
export type Context = { authed: boolean; user: SessionUser | null };

const t = initTRPC.context<Context>().create({ transformer: superjson });

// Nothing is reachable without a session. Because this is the only kind of procedure we export,
// a route added later can't be left open by accident.
const requireAuth = t.middleware(({ ctx, next }) => {
  if (!ctx.authed) throw new TRPCError({ code: 'UNAUTHORIZED', message: 'Sign in required' });
  return next();
});

// Services throw plain domain errors; translate them to the right HTTP status here.
const mapDomainErrors = t.middleware(async ({ next }) => {
  const result = await next();
  if (!result.ok) {
    const cause = result.error.cause;
    if (cause instanceof NotFoundError) {
      throw new TRPCError({ code: 'NOT_FOUND', message: cause.message });
    }
    if (cause instanceof ForbiddenError) {
      throw new TRPCError({ code: 'FORBIDDEN', message: cause.message });
    }
    if (cause instanceof BadRequestError) {
      throw new TRPCError({ code: 'BAD_REQUEST', message: cause.message });
    }
    if (cause instanceof ZodError) {
      throw new TRPCError({ code: 'BAD_REQUEST', message: z.prettifyError(cause) });
    }
  }
  return result;
});

const requireSession = t.middleware(({ ctx, next }) => {
  if (!ctx.user) throw new TRPCError({ code: 'UNAUTHORIZED', message: 'Sign in required' });
  return next({ ctx: { user: ctx.user } });
});

export const router = t.router;
/**
 * `ctx.person` is who the request acts for (the API token acts for the owner), and `ctx.actor` the
 * same for the services that record who made a change.
 */
const withActor = t.middleware(async ({ ctx, next }) => {
  const person = ctx.user ?? (await ownerUser());
  const actor: Actor = { source: 'user', userId: person.id };
  return next({ ctx: { person, actor } });
});
const authedProcedure = t.procedure.use(requireAuth).use(mapDomainErrors);
export const procedure = authedProcedure.use(withActor);
/** Browser session only: the API token (for machines) doesn't open these. `ctx.user` is who it is. */
export const sessionProcedure = authedProcedure.use(requireSession).use(withActor);
/** The owner and admins: managing people, deleting for good. */
export const adminProcedure = sessionProcedure.use(({ ctx, next }) => {
  if (!isAdmin(ctx.user)) {
    throw new TRPCError({ code: 'FORBIDDEN', message: 'Only an admin can do this' });
  }
  return next();
});
/**
 * The owner alone: the owner's private areas that aren't per-person yet (agent chats, connected
 * apps, the calendar URL), and the server's API token, which acts for the owner.
 */
export const ownerProcedure = sessionProcedure.use(({ ctx, next }) => {
  if (ctx.user.role !== 'owner') {
    throw new TRPCError({ code: 'FORBIDDEN', message: "Only the workspace's owner can do this" });
  }
  return next();
});
