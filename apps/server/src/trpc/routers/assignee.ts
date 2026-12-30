import { z } from 'zod';
import {
  createAgent,
  deleteAgent,
  listAssignees,
  setAgentImage,
  setPersonName,
} from '../../services/assignees';
import { procedure, router, sessionProcedure } from '../trpc';

export const assigneeRouter = router({
  list: procedure.query(() => listAssignees()),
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
  deleteAgent: procedure
    .input(z.object({ id: z.uuid() }))
    .mutation(({ input }) => deleteAgent(input.id)),
});
