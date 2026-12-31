import { getConnector, listConnectors } from '@task-app/connectors';
import { z } from 'zod';
import { createConnectorContext, getConnectorStatus } from '../../services/connector-context';
import { NotFoundError } from '../../services/errors';
import { FIRST_WORKSPACE } from '../../services/scope';
import { procedure, router } from '../trpc';

export const connectorRouter = router({
  list: procedure.query(({ ctx }) =>
    listConnectors().map((c) => ({
      id: c.id,
      name: c.name,
      description: c.description ?? null,
      canSync: !!c.pull,
      status: getConnectorStatus(c.id, ctx.actor),
    })),
  ),

  /** "Sync now" from Settings. */
  sync: procedure.input(z.object({ id: z.string() })).mutation(async ({ ctx, input }) => {
    const connector = getConnector(input.id);
    // Connectors run in the first workspace only, from the server's settings.
    const theirs = ctx.actor.workspaceId === FIRST_WORKSPACE.workspaceId;
    if (!connector?.pull || !theirs) throw new NotFoundError(`${input.id} can't be synced`);
    await connector.pull(createConnectorContext(connector.id, ctx.actor));
    return getConnectorStatus(connector.id, ctx.actor);
  }),
});
