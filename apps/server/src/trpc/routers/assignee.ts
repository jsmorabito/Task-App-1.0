import { z } from 'zod';
import {
  createAgent,
  deleteAgent,
  listAssignees,
  renameAgent,
  setOwnerName,
} from '../../services/assignees';
import { procedure, router } from '../trpc';

export const assigneeRouter = router({
  list: procedure.query(() => listAssignees()),
  createAgent: procedure
    .input(z.object({ name: z.string().trim().min(1).max(60) }))
    .mutation(({ input }) => createAgent(input.name)),
  renameAgent: procedure
    .input(z.object({ id: z.uuid(), name: z.string().trim().min(1).max(60) }))
    .mutation(({ input }) => renameAgent(input.id, input.name)),
  setOwnerName: procedure
    .input(z.object({ name: z.string().trim().min(1).max(60) }))
    .mutation(({ input }) => setOwnerName(input.name)),
  deleteAgent: procedure
    .input(z.object({ id: z.uuid() }))
    .mutation(({ input }) => deleteAgent(input.id)),
});
