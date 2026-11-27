import { initTRPC, TRPCError } from '@trpc/server';
import superjson from 'superjson';
import { z, ZodError } from 'zod';
import { BadRequestError, NotFoundError } from '../services/errors';

/** `authed`: a browser session or the API token. `session`: a browser session only. */
export type Context = { authed: boolean; session: boolean };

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
  if (!ctx.session) throw new TRPCError({ code: 'UNAUTHORIZED', message: 'Sign in required' });
  return next();
});

export const router = t.router;
export const procedure = t.procedure.use(requireAuth).use(mapDomainErrors);
/** Browser session only: the API token (for machines) doesn't open these (the agent chat's history). */
export const sessionProcedure = procedure.use(requireSession);
