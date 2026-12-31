import { getConnector, listConnectors } from '@task-app/connectors';
import { z } from 'zod';
import { canPull, connectorStatus, pullConnector } from '../../services/connector-runtime';
import { NotFoundError } from '../../services/errors';
import { procedure, router } from '../trpc';

export const connectorRouter = router({
  list: procedure.query(({ ctx }) =>
    listConnectors().map((c) => ({
      id: c.id,
      name: c.name,
      description: c.description ?? null,
      canSync: canPull(c, ctx.actor),
      status: connectorStatus(c, ctx.actor),
    })),
  ),

  /** "Sync now" from Settings. */
  sync: procedure.input(z.object({ id: z.string() })).mutation(async ({ ctx, input }) => {
    const connector = getConnector(input.id);
    if (!connector) throw new NotFoundError(`${input.id} can't be synced`);
    await pullConnector(connector, ctx.actor);
    return connectorStatus(connector, ctx.actor);
  }),
});
