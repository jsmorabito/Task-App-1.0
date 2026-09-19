import { initTRPC, TRPCError } from '@trpc/server';
import superjson from 'superjson';
import { z, ZodError } from 'zod';
import { BadRequestError, NotFoundError } from '../services/errors';

const t = initTRPC.create({ transformer: superjson });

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

export const router = t.router;
export const publicProcedure = t.procedure.use(mapDomainErrors);
