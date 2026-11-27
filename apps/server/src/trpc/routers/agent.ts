import { z } from 'zod';
import { agentStatus } from '../../services/agent';
import { deleteChat, getChat, listChats, renameChat } from '../../services/agent-chats';
import { sessionProcedure as procedure, router } from '../trpc';

// Chat history for the agent panel. Session only, like POST /agent/chat: the API token doesn't open it.
// Sending a message streams, so it is a route (/agent/chat).
export const agentRouter = router({
  /** Which model the agent uses, or which settings are missing. Never includes a key. */
  status: procedure.query(() => agentStatus()),
  list: procedure.query(() => listChats()),
  get: procedure.input(z.object({ id: z.uuid() })).query(({ input }) => getChat(input.id)),
  rename: procedure
    .input(z.object({ id: z.uuid(), title: z.string().max(200) }))
    .mutation(({ input }) => renameChat(input.id, input.title)),
  delete: procedure.input(z.object({ id: z.uuid() })).mutation(({ input }) => deleteChat(input.id)),
});
