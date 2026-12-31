import {
  listConnectors,
  type Connector,
  type ConnectorContext,
  type ConnectorStatus,
} from '@task-app/connectors';
import { createConnectorContext, getConnectorStatus } from './connector-context';
import { NotFoundError } from './errors';
import { startIssueListener } from './events';
import { FIRST_WORKSPACE, type Scope } from './scope';
import { serverOwnerWorkspace } from './users';

type Started = { connector: Connector; ctx: ConnectorContext; stop?: () => void | Promise<void> };

let started: Started[] = [];
let stopListener: (() => Promise<void>) | undefined;

/** The workspace each long-running connector was started for, or why there is none. */
const startedFor = new Map<string, Scope | { problem: string }>();

/** A long-running connector works in the one workspace its setting names; any other works in all. */
const worksIn = (connector: Connector, { workspaceId }: Scope) => {
  if (!connector.start) return true;
  const target = startedFor.get(connector.id);
  return !!target && 'workspaceId' in target && target.workspaceId === workspaceId;
};

export function connectorStatus(connector: Connector, scope: Scope): ConnectorStatus {
  if (worksIn(connector, scope)) return getConnectorStatus(connector.id, scope);
  const target = startedFor.get(connector.id);
  // A wrong setting belongs to no workspace, so it shows in all of them.
  return target && 'problem' in target
    ? { state: 'error', detail: target.problem }
    : { state: 'disabled', detail: 'Not set up for this workspace' };
}

/** The long-running connectors at work in a workspace. */
export const connectorsRunningIn = ({ workspaceId }: Scope) =>
  started
    .map(({ connector }) => connector)
    .filter((connector) => {
      const target = startedFor.get(connector.id);
      return !!target && 'workspaceId' in target && target.workspaceId === workspaceId;
    });

export const canPull = (connector: Connector, scope: Scope) =>
  !!connector.pull && worksIn(connector, scope);

/** "Sync now". Refused where the connector doesn't work, rather than syncing its own workspace. */
export async function pullConnector(connector: Connector, scope: Scope) {
  if (!canPull(connector, scope)) throw new NotFoundError(`${connector.id} can't be synced`);
  await connector.pull!(createConnectorContext(connector.id, scope));
}

/** The workspace a connector's setting names (`main` without one), or what is wrong with it. */
async function targetOf({ workspaceSetting }: Connector): Promise<Scope | { problem: string }> {
  const slug = workspaceSetting && process.env[workspaceSetting]?.trim();
  if (!slug) return FIRST_WORKSPACE;
  return (
    (await serverOwnerWorkspace({ slug })) ?? {
      problem: `${workspaceSetting} isn't the address of a workspace the server owner is in`,
    }
  );
}

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Boot every connector that has a long-running part. One failing never affects the others or the server. */
export async function startConnectors() {
  for (const connector of listConnectors()) {
    if (!connector.start) continue;
    const target = await targetOf(connector).catch((err) => ({ problem: message(err) }));
    startedFor.set(connector.id, target);
    if ('problem' in target) {
      console.error(`[connector:${connector.id}] not started: ${target.problem}`);
      continue;
    }
    const ctx = createConnectorContext(connector.id, target);
    try {
      const stop = await connector.start(ctx);
      // A connector that isn't running (disabled, misconfigured) returns nothing to stop. Track
      // only real ones — this decides whether the server opens a LISTEN connection at all.
      if (stop) started.push({ connector, ctx, stop });
    } catch (err) {
      ctx.log('failed to start', err);
      ctx.setStatus({ state: 'error', detail: message(err) });
    }
  }

  // Only hold a LISTEN connection when something will use it. A hosted deployment runs no
  // long-running connector (Obsidian needs the machine with the vault), and a pooled database
  // has few connections to spare. On every (re)connect, re-sync: changes may have landed before
  // LISTEN took effect or while it was down.
  if (started.length > 0) {
    stopListener = startIssueListener(() => {
      for (const { connector, ctx } of started) {
        connector.pull?.(ctx).catch((err) => ctx.log('re-sync after LISTEN connect failed', err));
      }
    });
  }
}

export async function stopConnectors() {
  const toStop = started;
  started = [];
  await Promise.allSettled(toStop.map(({ stop }) => stop?.()));
  await stopListener?.();
}
