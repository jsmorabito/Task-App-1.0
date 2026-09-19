import type { ConnectorContext } from '@task-app/connectors';
import { eq } from 'drizzle-orm';
import { db, schema } from '../db';
import { upsertFromExternal } from './issues';

const { connectorState } = schema;

export function createConnectorContext(connectorId: string): ConnectorContext {
  return {
    upsertIssue: (input) => upsertFromExternal(connectorId, input),

    async getState() {
      const [row] = await db
        .select()
        .from(connectorState)
        .where(eq(connectorState.connectorId, connectorId));
      return { config: row?.config ?? {}, cursor: row?.cursor ?? null };
    },

    async setState(patch) {
      await db
        .insert(connectorState)
        .values({
          connectorId,
          config: patch.config ?? {},
          cursor: patch.cursor ?? null,
          lastSyncedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: connectorState.connectorId,
          set: {
            ...(patch.config && { config: patch.config }),
            ...(patch.cursor !== undefined && { cursor: patch.cursor }),
            lastSyncedAt: new Date(),
          },
        });
    },

    log: (message, meta) => console.log(`[connector:${connectorId}]`, message, meta ?? ''),
  };
}
