import { z } from 'zod';
import { env } from '../../env';
import {
  approve,
  checkAuthorizeRequest,
  chosenWorkspace,
  consentWorkspaces,
  disconnect,
  listConnections,
} from '../../services/oauth';
import { accountProcedure, sessionProcedure as procedure, router } from '../trpc';

const authorizeRequest = z.object({
  clientId: z.string(),
  redirectUri: z.string(),
  codeChallenge: z.string(),
  codeChallengeMethod: z.string(),
  responseType: z.string(),
  state: z.string().optional(),
  /** The connector's address, when the client sends it; it may name the workspace. */
  resource: z.string().optional(),
});

/**
 * The consent page (`/connect`) and Settings → Claude connector: each person's own. A connected
 * app acts for whoever approved it. The page stands outside any workspace, so its two procedures take the
 * account: `ctx.person` would be who they are in the first workspace, which they needn't be in.
 */
export const oauthRouter = router({
  /** What the consent page shows: the app's name and the workspaces, or why it can't go ahead. */
  request: accountProcedure.input(authorizeRequest).query(async ({ ctx, input }) => {
    const checked = await checkAuthorizeRequest(input);
    const workspaces = await consentWorkspaces(ctx.account.id, checked.clientName, input.resource);
    return { ...checked, workspaces };
  }),
  /** `workspace`: the one picked, by its address. */
  approve: accountProcedure
    .input(authorizeRequest.extend({ workspace: z.string().optional() }))
    .mutation(async ({ ctx, input }) =>
      approve(input, await chosenWorkspace(ctx.account.id, input)),
    ),
  /** `enabled`: /mcp (and so the connector) exists only with API_TOKEN set. */
  connections: procedure.query(async ({ ctx }) => ({
    enabled: Boolean(env.API_TOKEN),
    connections: env.API_TOKEN ? await listConnections(ctx.actor) : [],
  })),
  disconnect: procedure
    .input(z.object({ clientId: z.string() }))
    .mutation(({ ctx, input }) => disconnect(input.clientId, ctx.actor)),
});
