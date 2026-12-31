import { listConnectors, type Connector, type ConnectorContext } from '@task-app/connectors';
import { createConnectorContext } from './connector-context';
import { startIssueListener } from './events';
import { FIRST_WORKSPACE } from './scope';

type Started = { connector: Connector; ctx: ConnectorContext; stop?: () => void | Promise<void> };

let started: Started[] = [];
let stopListener: (() => Promise<void>) | undefined;

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Boot every connector that has a long-running part. One failing never affects the others or the server. */
export async function startConnectors() {
  for (const connector of listConnectors()) {
    if (!connector.start) continue;
    const ctx = createConnectorContext(connector.id, FIRST_WORKSPACE);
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
