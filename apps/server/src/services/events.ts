import { EventEmitter } from 'node:events';
import { sql } from 'drizzle-orm';
import { Client } from 'pg';
import { pgConfig, type Executor } from '../db';
import type { Scope } from './scope';

/** Carries its workspace: a listener acts for one, and must not hear of another's issues. */
export type IssueEvent = Scope & { type: 'upsert' | 'deleted'; id: string };

const CHANNEL = 'issue_changed';

/**
 * Issue changes are announced with Postgres NOTIFY rather than an in-memory emitter, because they
 * come from several processes: the API, the MCP server (Claude), scripts. Postgres delivers a
 * NOTIFY sent inside a transaction only if that transaction commits.
 */
export async function notifyIssue(
  ex: Executor,
  { type, id }: Omit<IssueEvent, 'workspaceId'>,
  { workspaceId }: Scope,
) {
  const event: IssueEvent = { type, id, workspaceId };
  await ex.execute(sql`select pg_notify(${CHANNEL}, ${JSON.stringify(event)})`);
}

/** Local fan-out for whatever the listener below receives. */
export const issueEvents = new EventEmitter();

/**
 * Holds one dedicated connection open on LISTEN and re-emits notifications on `issueEvents`.
 * Reconnects on its own. `onConnected` fires after every successful connection — the first one
 * (changes may have landed between a subscriber attaching and LISTEN taking effect) and every
 * later one (changes missed while the connection was down) — so listeners can re-sync.
 *
 * Needs a session-level connection: Supabase's *session* pooler or a direct connection. The
 * transaction pooler can't hold a LISTEN.
 */
export function startIssueListener(onConnected: () => void): () => Promise<void> {
  let stopped = false;
  let failures = 0;
  let client: Client | null = null;
  let retry: NodeJS.Timeout | undefined;

  const connect = async () => {
    if (stopped) return;
    const c = new Client(pgConfig);
    client = c;

    let dropped = false;
    const drop = () => {
      if (dropped) return;
      dropped = true;
      c.removeAllListeners();
      c.on('error', () => {});
      c.end().catch(() => {});
      if (!stopped) retry = setTimeout(connect, 2000);
    };
    c.on('error', drop);
    c.on('end', drop);
    c.on('notification', (message) => {
      if (message.channel !== CHANNEL || !message.payload) return;
      try {
        issueEvents.emit('change', JSON.parse(message.payload) as IssueEvent);
      } catch {
        // malformed payload — ignore
      }
    });

    try {
      await c.connect();
      await c.query(`LISTEN ${CHANNEL}`);
      failures = 0;
      onConnected();
    } catch (err) {
      // Log the first failure and then every 30th (~1/min), so a misconfiguration is visible
      // without flooding the log.
      if (failures++ % 30 === 0) {
        console.warn(
          'LISTEN connection failed; retrying:',
          err instanceof Error ? err.message : err,
        );
      }
      drop();
    }
  };

  void connect();

  return async () => {
    stopped = true;
    clearTimeout(retry);
    await client?.end().catch(() => {});
  };
}
