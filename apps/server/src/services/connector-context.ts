import type {
  ConnectorContext,
  ConnectorIssue,
  ConnectorStatus,
  IssueChange,
} from '@task-app/connectors';
import { eq } from 'drizzle-orm';
import { db, schema } from '../db';
import { ownerActor, type Actor } from './actor';
import { NotFoundError } from './errors';
import { issueEvents } from './events';
import { createIssue, getIssue, listAllIssues, updateIssue, upsertFromExternal } from './issues';
import { createIssueInput, updateIssueInput } from './schemas';

const { connectorState } = schema;

const statuses = new Map<string, ConnectorStatus>();

/** Connectors without a long-running part (webhooks) are simply "active". */
export const getConnectorStatus = (id: string): ConnectorStatus =>
  statuses.get(id) ?? { state: 'active' };

type IssueLike = {
  id: string;
  identifier: string;
  title: string;
  description: string | null;
  priority: number;
  dueDate: string | null;
  targetDate: string | null;
  updatedAt: Date;
  team: { key: string };
  state: { name: string; type: ConnectorIssue['statusType'] };
  labels: { name: string }[];
};

const toConnectorIssue = (i: IssueLike): ConnectorIssue => ({
  id: i.id,
  identifier: i.identifier,
  teamKey: i.team.key,
  title: i.title,
  description: i.description ?? '',
  status: i.state.name,
  statusType: i.state.type,
  priority: i.priority,
  dueDate: i.dueDate,
  targetDate: i.targetDate,
  labels: i.labels.map((l) => l.name),
  updatedAt: i.updatedAt,
});

export function createConnectorContext(connectorId: string): ConnectorContext {
  // Obsidian is the owner editing a note; any other connector acts for nobody.
  const actor = async (): Promise<Actor> =>
    connectorId === 'obsidian' ? ownerActor(connectorId) : { source: connectorId, userId: null };

  return {
    upsertIssue: async (input) => upsertFromExternal(input, await actor()),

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

    env: { ...process.env },
    setStatus: (status) => void statuses.set(connectorId, status),

    issues: {
      async list(opts) {
        return (await listAllIssues(opts)).map(toConnectorIssue);
      },

      async get(ref) {
        try {
          return toConnectorIssue(await getIssue(ref));
        } catch (err) {
          if (err instanceof NotFoundError) return null;
          throw err;
        }
      },

      async create(input) {
        const { status, ...rest } = input;
        return toConnectorIssue(
          await createIssue(createIssueInput.parse({ ...rest, state: status }), await actor()),
        );
      },

      async update(ref, patch) {
        const { status, ...rest } = patch;
        return toConnectorIssue(
          await updateIssue(ref, updateIssueInput.parse({ ...rest, state: status }), await actor()),
        );
      },

      onChange(handler) {
        const listener = (change: IssueChange) => handler(change);
        issueEvents.on('change', listener);
        return () => void issueEvents.off('change', listener);
      },
    },
  };
}
