import { initTRPC, TRPCError } from '@trpc/server';
import superjson from 'superjson';
import { z, ZodError } from 'zod';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../services/errors';
import type { PersonActor } from '../services/actor';
import { NO_WORKSPACE, type RequestAuth } from '../auth';
import { isAdmin } from '../services/users';

/** How the request got in, and who it acts for in the workspace it names (auth.ts). */
export type Context = RequestAuth;

const t = initTRPC.context<Context>().create({ transformer: superjson });

// Nothing is reachable without a session. Because this is the only kind of procedure we export,
// a route added later can't be left open by accident.
const requireAuth = t.middleware(({ ctx, next }) => {
  if (!ctx.auth) throw new TRPCError({ code: 'UNAUTHORIZED', message: 'Sign in required' });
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
    if (cause instanceof ConflictError) {
      throw new TRPCError({ code: 'CONFLICT', message: cause.message });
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
  if (ctx.auth !== 'session') {
    throw new TRPCError({ code: 'UNAUTHORIZED', message: 'Sign in required' });
  }
  return next();
});

export const router = t.router;
/**
 * `ctx.person` is who the request acts for in the workspace it names (the API token acts for the
 * server owner), and `ctx.actor` the same for the services that record who made a change.
 */
const withActor = t.middleware(({ ctx, next }) => {
  const { person } = ctx;
  if (!person) throw new TRPCError({ code: 'NOT_FOUND', message: NO_WORKSPACE });
  const actor: PersonActor = { workspaceId: person.workspaceId, source: 'user', userId: person.id };
  return next({ ctx: { person, actor } });
});
const authedProcedure = t.procedure.use(requireAuth).use(mapDomainErrors);
export const procedure = authedProcedure.use(withActor);
/**
 * Browser session only: the API token (for machines) doesn't open these. Everything that is one person's
 * own (inbox, reminders, favorites, checklist, chats, connected apps, calendar) is one.
 */
export const sessionProcedure = authedProcedure.use(requireSession).use(withActor);
/** Someone signed in, in no workspace in particular (`ctx.person` may be null): creating one, connecting an app. */
export const accountProcedure = authedProcedure.use(requireSession).use(({ ctx, next }) => {
  if (!ctx.account) throw new TRPCError({ code: 'UNAUTHORIZED', message: 'Sign in required' });
  return next({ ctx: { account: ctx.account } });
});
/** The workspace's owner and admins: managing people, deleting for good. */
export const adminProcedure = sessionProcedure.use(({ ctx, next }) => {
  if (!isAdmin(ctx.person)) {
    throw new TRPCError({ code: 'FORBIDDEN', message: 'Only an admin can do this' });
  }
  return next();
});
/**
 * The person who runs the server, in a workspace they are in: only the server's API token, which acts for
 * them, and the controls over every account and workspace (`server.*`).
 */
export const serverOwnerProcedure = sessionProcedure.use(({ ctx, next }) => {
  if (!ctx.person.isServerOwner) {
    throw new TRPCError({ code: 'FORBIDDEN', message: 'Only the server owner can do this' });
  }
  return next();
});
