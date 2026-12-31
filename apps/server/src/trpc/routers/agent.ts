import { z } from 'zod';
import { agentStatus } from '../../services/agent';
import { deleteChat, getChat, listChats, renameChat } from '../../services/agent-chats';
import { serverOwnerProcedure as procedure, router } from '../trpc';

// Chat history for the agent panel. The owner's session only, until chats belong to a person,
// like POST /agent/chat: neither a member nor the API token opens it.
// Sending a message streams, so it is a route (/agent/chat).
export const agentRouter = router({
  /** Which model the agent uses, or which settings are missing. Never includes a key. */
  status: procedure.query(() => agentStatus()),
  list: procedure.query(({ ctx }) => listChats(ctx.actor)),
  get: procedure
    .input(z.object({ id: z.uuid() }))
    .query(({ ctx, input }) => getChat(input.id, ctx.actor)),
  rename: procedure
    .input(z.object({ id: z.uuid(), title: z.string().max(200) }))
    .mutation(({ ctx, input }) => renameChat(input.id, input.title, ctx.actor)),
  delete: procedure
    .input(z.object({ id: z.uuid() }))
    .mutation(({ ctx, input }) => deleteChat(input.id, ctx.actor)),
});
