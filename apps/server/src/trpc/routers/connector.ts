import { getConnector, listConnectors } from '@task-app/connectors';
import { z } from 'zod';
import { createConnectorContext, getConnectorStatus } from '../../services/connector-context';
import { NotFoundError } from '../../services/errors';
import { procedure, router } from '../trpc';

export const connectorRouter = router({
  list: procedure.query(() =>
    listConnectors().map((c) => ({
      id: c.id,
      name: c.name,
      description: c.description ?? null,
      canSync: !!c.pull,
      status: getConnectorStatus(c.id),
    })),
  ),

  /** "Sync now" from Settings. */
  sync: procedure.input(z.object({ id: z.string() })).mutation(async ({ input }) => {
    const connector = getConnector(input.id);
    if (!connector?.pull) throw new NotFoundError(`${input.id} can't be synced`);
    await connector.pull(createConnectorContext(connector.id));
    return getConnectorStatus(connector.id);
  }),
});
