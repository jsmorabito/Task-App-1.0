import { z } from 'zod';
import {
  createAgent,
  deleteAgent,
  listAssignees,
  setAgentImage,
  setPersonImage,
  setPersonName,
} from '../../services/assignees';
import { procedure, router, sessionProcedure } from '../trpc';

export const assigneeRouter = router({
  list: procedure.query(({ ctx }) => listAssignees(ctx.actor)),
  createAgent: procedure
    .input(z.object({ name: z.string().trim().min(1).max(60) }))
    .mutation(({ ctx, input }) => createAgent(input.name, ctx.actor)),
  setAgentImage: procedure
    .input(z.object({ id: z.uuid(), image: z.string().nullable() }))
    .mutation(({ ctx, input }) => setAgentImage(input.id, input.image, ctx.actor)),
  /** The signed-in person's own name. */
  setMyName: sessionProcedure
    .input(z.object({ name: z.string().trim().min(1).max(60) }))
    .mutation(({ ctx, input }) => setPersonName(ctx.person.id, input.name, ctx.actor)),
  /** Their own picture. */
  setMyImage: sessionProcedure
    .input(z.object({ image: z.string().nullable() }))
    .mutation(({ ctx, input }) => setPersonImage(ctx.person.id, input.image, ctx.actor)),
  deleteAgent: procedure
    .input(z.object({ id: z.uuid() }))
    .mutation(({ ctx, input }) => deleteAgent(input.id, ctx.actor)),
});
