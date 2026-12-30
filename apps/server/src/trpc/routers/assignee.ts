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
  list: procedure.query(({ ctx }) => listAssignees(ctx.person.id)),
  createAgent: procedure
    .input(z.object({ name: z.string().trim().min(1).max(60) }))
    .mutation(({ input }) => createAgent(input.name)),
  setAgentImage: procedure
    .input(z.object({ id: z.uuid(), image: z.string().nullable() }))
    .mutation(({ input }) => setAgentImage(input.id, input.image)),
  /** The signed-in person's own name. */
  setMyName: sessionProcedure
    .input(z.object({ name: z.string().trim().min(1).max(60) }))
    .mutation(({ ctx, input }) => setPersonName(ctx.user.id, input.name)),
  /** Their own picture. */
  setMyImage: sessionProcedure
    .input(z.object({ image: z.string().nullable() }))
    .mutation(({ ctx, input }) => setPersonImage(ctx.user.id, input.image)),
  deleteAgent: procedure
    .input(z.object({ id: z.uuid() }))
    .mutation(({ ctx, input }) => deleteAgent(input.id, ctx.actor)),
});
