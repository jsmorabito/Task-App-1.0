import assert from 'node:assert/strict';
import { test } from 'node:test';
import { owner } from '../test-actors';

// Opt-in, like the other *.db.test.ts files: TEST_DATABASE_URL must name a test/scratch database.
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && /test|scratch/i.test(new URL(url).pathname);

test(
  'oauth: tokens are swapped once, and a disconnect ends them all',
  { skip: !safe && 'set TEST_DATABASE_URL to a test/scratch database' },
  async (t) => {
    process.env.DATABASE_URL = url; // read when `db` is first imported, below
    const { runMigrations } = await import('../db/migrate');
    const { db, pool, schema } = await import('../db');
    const { eq } = await import('drizzle-orm');
    const oauth = await import('./oauth');
    await runMigrations();
    const USER = await owner();

    const redirectUri = 'https://example.com/cb';
    const exchange = (clientId: string, code: string, verifier: string) =>
      oauth.exchangeToken({
        grant_type: 'authorization_code',
        code,
        client_id: clientId,
        redirect_uri: redirectUri,
        code_verifier: verifier,
      });
    // RFC 7636, appendix B.
    const VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
    const connect = async () => {
      const { client_id: clientId } = await oauth.registerClient({ redirect_uris: [redirectUri] });
      const approve = async () =>
        (
          await oauth.approve(
            {
              clientId,
              redirectUri,
              codeChallenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
              codeChallengeMethod: 'S256',
              responseType: 'code',
            },
            USER,
          )
        ).code;
      const code = await approve();
      return { clientId, code, approve, tokens: await exchange(clientId, code, VERIFIER) };
    };
    const refresh = (refresh_token: string) =>
      oauth.exchangeToken({ grant_type: 'refresh_token', refresh_token });

    await t.test('a code or refresh token works once', async () => {
      const { clientId, code, tokens } = await connect();
      await assert.rejects(exchange(clientId, code, VERIFIER), /used/);
      const both = await Promise.allSettled([
        refresh(tokens.refresh_token),
        refresh(tokens.refresh_token),
      ]);
      assert.deepEqual(both.map((r) => r.status).toSorted(), ['fulfilled', 'rejected']);
      assert.equal(await oauth.verifyAccessToken(tokens.access_token), null, 'the old one ended');
    });

    await t.test('a code presented with a wrong verifier stays used up', async () => {
      const { clientId, approve } = await connect();
      const code = await approve();
      await assert.rejects(exchange(clientId, code, 'x'.repeat(43)), /code_verifier/);
      await assert.rejects(exchange(clientId, code, VERIFIER), /used/);
    });

    await t.test('a disconnect during a refresh leaves no working token', async () => {
      const { clientId, tokens } = await connect();
      const holdWorkspace = await pool.connect();
      const holdCode = await pool.connect();
      /** Until this many queries wait for a lock (asked outside a transaction, which would cache it). */
      const waiting = async (n: number) => {
        for (let i = 0; i < 200; i++) {
          const { rows } = await pool.query(
            `select count(*)::int as n from pg_stat_activity
              where datname = current_database() and wait_event_type = 'Lock'`,
          );
          if (rows[0].n >= n) return;
          await new Promise((r) => setTimeout(r, 10));
        }
        assert.fail(`${n} queries never waited`);
      };
      try {
        // Stops the refresh after it used up the old token, before it can write the new one (which
        // needs the workspace's row)…
        await holdWorkspace.query('begin');
        await holdWorkspace.query('select 1 from workspaces where id = $1 for update', [
          USER.workspaceId,
        ]);
        // …and a disconnect after it deleted the tokens, before it looks for any left.
        await holdCode.query('begin');
        await holdCode.query('select 1 from oauth_codes where client_id = $1 for update', [
          clientId,
        ]);
        const refreshed = refresh(tokens.refresh_token);
        await waiting(1);
        const disconnected = oauth.disconnect(clientId, USER);
        await waiting(2);
        await holdWorkspace.query('commit');
        const next = await refreshed;
        await holdCode.query('commit');
        await disconnected;

        assert.equal(await oauth.verifyAccessToken(next.access_token), null);
        await assert.rejects(refresh(next.refresh_token), /invalid/);
        const left = await db
          .select()
          .from(schema.oauthClients)
          .where(eq(schema.oauthClients.clientId, clientId));
        assert.equal(left.length, 0, 'the registration is gone too');
      } finally {
        // Destroyed, not returned: a failure above may leave a transaction open.
        holdWorkspace.release(true);
        holdCode.release(true);
      }
    });

    await pool.end();
  },
);
