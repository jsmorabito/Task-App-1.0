import type { ConnectorContext, ConnectorIssue, ConnectorStatus } from '@task-app/connectors';
import { and, eq } from 'drizzle-orm';
import { db, schema } from '../db';
import { ownerActor, type Actor } from './actor';
import { BadRequestError, NotFoundError } from './errors';
import { issueEvents, type IssueEvent } from './events';
import { createWholeImage, readImage } from './images';
import { createIssue, getIssue, listAllIssues, updateIssue, upsertFromExternal } from './issues';
import { FIRST_WORKSPACE, type Scope } from './scope';
import { inWorkspace } from './scoped';
import { createIssueInput, updateIssueInput } from './schemas';

const { connectorState } = schema;

const statuses = new Map<string, ConnectorStatus>();
const statusKey = (id: string, scope: Scope) => `${scope.workspaceId}:${id}`;

/**
 * What a connector last said about itself. Those without a long-running part (webhooks) are simply
 * "active". To show it, use `connectorStatus` (connector-runtime.ts): it knows where the others run.
 */
export const getConnectorStatus = (id: string, scope: Scope): ConnectorStatus =>
  statuses.get(statusKey(id, scope)) ?? { state: 'active' };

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

/** What a connector works with, for one workspace: it only reads, writes and hears of its issues. */
export function createConnectorContext(
  connectorId: string,
  { workspaceId }: Scope,
): ConnectorContext {
  const scope: Scope = { workspaceId };
  // Obsidian is the owner editing a note; any other connector acts for nobody.
  const actor = async (): Promise<Actor> =>
    connectorId === 'obsidian'
      ? ownerActor(connectorId, scope)
      : { ...scope, source: connectorId, userId: null };

  return {
    workspace: { id: workspaceId, isFirst: workspaceId === FIRST_WORKSPACE.workspaceId },

    upsertIssue: async (input) => upsertFromExternal(input, await actor()),

    async getState() {
      const [row] = await db
        .select()
        .from(connectorState)
        .where(
          and(inWorkspace(connectorState, scope), eq(connectorState.connectorId, connectorId)),
        );
      return { config: row?.config ?? {}, cursor: row?.cursor ?? null };
    },

    async setState(patch) {
      await db
        .insert(connectorState)
        .values({
          workspaceId,
          connectorId,
          config: patch.config ?? {},
          cursor: patch.cursor ?? null,
          lastSyncedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [connectorState.workspaceId, connectorState.connectorId],
          set: {
            ...(patch.config && { config: patch.config }),
            ...(patch.cursor !== undefined && { cursor: patch.cursor }),
            lastSyncedAt: new Date(),
          },
        });
    },

    log: (message, meta) => console.log(`[connector:${connectorId}]`, message, meta ?? ''),

    env: { ...process.env },
    setStatus: (status) => void statuses.set(statusKey(connectorId, scope), status),

    images: {
      async read(id) {
        await actor();
        return readImage(id, scope);
      },

      async create(bytes) {
        try {
          return (await createWholeImage(Buffer.from(bytes), await actor())).id;
        } catch (err) {
          if (err instanceof BadRequestError) return null;
          throw err;
        }
      },
    },

    issues: {
      // Reading also takes the actor: one who lost access to the workspace may not go on copying it.
      async list(opts) {
        await actor();
        return (await listAllIssues(scope, opts)).map(toConnectorIssue);
      },

      async get(ref) {
        try {
          return toConnectorIssue(await getIssue(ref, await actor()));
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
        const listener = ({ type, id, ...event }: IssueEvent) => {
          if (event.workspaceId === workspaceId) handler({ type, id });
        };
        issueEvents.on('change', listener);
        return () => void issueEvents.off('change', listener);
      },
    },
  };
}
