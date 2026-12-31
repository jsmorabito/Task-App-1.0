import { and, desc, eq, gt, inArray, isNull, lt, max, or, sql } from 'drizzle-orm';
import { db, schema, type Executor } from '../db';
import { NO_WORKSPACE } from '../auth';
import { BadRequestError, NotFoundError } from './errors';
import type { Scope } from './scope';
import { inWorkspace } from './scoped';
import { personIn } from './users';
import { listWorkspacesOf } from './workspaces';
import {
  generateToken,
  hashToken,
  isValidRedirectUri,
  OAUTH_SCOPE,
  verifyPkce,
  workspaceOfResource,
} from './oauth-core';

const { oauthClients, oauthCodes, oauthTokens, workspaces } = schema;

/**
 * OAuth 2.1 authorization server for remote MCP clients — what lets Task App be added as a custom
 * connector in claude.ai / the Claude apps, which can't send a fixed bearer token. Flow:
 *
 * 1. The client finds us through `/.well-known/oauth-protected-resource` and
 *    `/.well-known/oauth-authorization-server` (routes/oauth.ts) and registers itself (RFC 7591).
 * 2. It sends the owner's browser to `/oauth/authorize`, which checks the request and hands it to
 *    the web app's consent page (`/connect`). The owner signs in there if needed and clicks Allow,
 *    which calls `approve()` over tRPC (session required) and redirects back with a code.
 * 3. The client exchanges the code + PKCE verifier for an access/refresh pair at `/oauth/token`.
 *
 * A connection reads and writes one workspace: the one its address names (`/mcp/<slug>`), else the one
 * picked on the consent page. Only the server owner can approve one, so there is no user id anywhere: a
 * valid token means they said yes. It works only while they are in that workspace (routes/mcp.ts).
 */

export class OAuthError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: 400 | 401 = 400,
  ) {
    super(message);
  }
}

const CODE_TTL_MS = 10 * 60 * 1000;
const ACCESS_TTL_MS = 60 * 60 * 1000;
const REFRESH_TTL_MS = 90 * 24 * 60 * 60 * 1000;

// ── registration ────────────────────────────────────────────────────────────────

export async function registerClient(body: Record<string, unknown>) {
  const name =
    typeof body.client_name === 'string' && body.client_name.trim()
      ? body.client_name.trim().slice(0, 100)
      : 'MCP client';
  const redirectUris = body.redirect_uris;
  if (
    !Array.isArray(redirectUris) ||
    redirectUris.length === 0 ||
    redirectUris.length > 10 ||
    !redirectUris.every(isValidRedirectUri)
  ) {
    throw new OAuthError(
      'invalid_redirect_uri',
      'redirect_uris must be 1–10 https:// (or http://localhost) URLs',
    );
  }

  // Registration is open by design (clients self-register), so keep abandoned registrations from
  // piling up: a client that never got a token within a day is dropped.
  await db
    .delete(oauthClients)
    .where(
      and(
        lt(oauthClients.createdAt, sql`now() - interval '1 day'`),
        sql`not exists (select 1 from ${oauthTokens} where ${oauthTokens.clientId} = ${oauthClients.clientId})`,
      ),
    );

  const clientId = generateToken(16);
  await db.insert(oauthClients).values({ clientId, clientName: name, redirectUris });
  return {
    client_id: clientId,
    client_id_issued_at: Math.floor(Date.now() / 1000),
    client_name: name,
    redirect_uris: redirectUris,
    token_endpoint_auth_method: 'none',
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    scope: OAUTH_SCOPE,
  };
}

async function findClient(clientId: unknown) {
  if (typeof clientId !== 'string' || !clientId) return null;
  const [row] = await db.select().from(oauthClients).where(eq(oauthClients.clientId, clientId));
  return row ?? null;
}

// ── authorization ───────────────────────────────────────────────────────────────

export type AuthorizeRequest = {
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  codeChallengeMethod: string;
  responseType: string;
  state?: string;
};

/**
 * Checks a `/oauth/authorize` request. Throws `NotFoundError`/`BadRequestError` when the client or
 * redirect URI is wrong — those must not redirect (RFC 6749 §4.1.2.1: we can't trust the URI) —
 * and returns an `error` code for problems the client should hear about at its redirect URI.
 */
export async function checkAuthorizeRequest(req: AuthorizeRequest) {
  const client = await findClient(req.clientId);
  if (!client) throw new NotFoundError('This app is not registered. Try connecting again.');
  if (!client.redirectUris.includes(req.redirectUri)) {
    throw new BadRequestError("The app's redirect address doesn't match its registration.");
  }
  let error: string | null = null;
  if (req.responseType !== 'code') error = 'unsupported_response_type';
  else if (req.codeChallengeMethod !== 'S256' || !req.codeChallenge) error = 'invalid_request';
  return { clientName: client.clientName, error };
}

/** Which workspace a connection is for: what its address says, and what was picked on the page. */
export type ConsentChoice = { resource?: string; workspace?: string };

/**
 * The workspaces to offer on the consent page: only the one in the connector's address if it names one,
 * else all of theirs. `connected`: an app of this name already reaches it.
 */
export async function consentWorkspaces(userId: string, clientName: string, resource?: string) {
  const named = workspaceOfResource(resource);
  const theirs = (await listWorkspacesOf(userId)).filter((w) => !named || w.slug === named);
  if (!theirs.length) throw new NotFoundError(NO_WORKSPACE);
  const connected = await db
    .selectDistinct({ slug: workspaces.slug })
    .from(oauthTokens)
    .innerJoin(oauthClients, eq(oauthClients.clientId, oauthTokens.clientId))
    .innerJoin(workspaces, eq(workspaces.id, oauthTokens.workspaceId))
    .where(
      and(
        eq(oauthClients.clientName, clientName),
        inArray(
          workspaces.slug,
          theirs.map((w) => w.slug),
        ),
        isNull(oauthTokens.revokedAt),
        gt(oauthTokens.refreshExpiresAt, sql`now()`),
      ),
    );
  return theirs.map(({ slug, name }) => ({
    slug,
    name,
    connected: connected.some((c) => c.slug === slug),
  }));
}

/** The workspace someone is approving, checked: the address decides, and it must be one they are in. */
export async function chosenWorkspace(
  userId: string,
  { resource, workspace }: ConsentChoice,
  otherwise: Scope,
): Promise<Scope> {
  const named = workspaceOfResource(resource);
  if (named && workspace && named !== workspace) {
    throw new BadRequestError("The connector's address is for another workspace");
  }
  const slug = named ?? workspace;
  if (slug === undefined) return otherwise;
  const person = await personIn(userId, { slug });
  if (!person) throw new NotFoundError(NO_WORKSPACE);
  return { workspaceId: person.workspaceId };
}

/** The owner clicked Allow (the caller holds a session): mint a single-use code. */
export async function approve(req: AuthorizeRequest, { workspaceId }: Scope) {
  const { error } = await checkAuthorizeRequest(req);
  if (error) throw new BadRequestError(`Invalid authorization request (${error})`);
  const code = generateToken(32);
  await db.insert(oauthCodes).values({
    workspaceId,
    codeHash: hashToken(code),
    clientId: req.clientId,
    redirectUri: req.redirectUri,
    codeChallenge: req.codeChallenge,
    scope: OAUTH_SCOPE,
    expiresAt: new Date(Date.now() + CODE_TTL_MS),
  });
  return { code };
}

// ── tokens ──────────────────────────────────────────────────────────────────────

async function issueTokens(
  ex: Executor,
  {
    workspaceId,
    clientId,
    scope,
  }: Pick<typeof oauthTokens.$inferSelect, 'workspaceId' | 'clientId' | 'scope'>,
) {
  const accessToken = generateToken(32);
  const refreshToken = generateToken(32);
  const now = Date.now();
  await ex.insert(oauthTokens).values({
    workspaceId,
    accessHash: hashToken(accessToken),
    refreshHash: hashToken(refreshToken),
    clientId,
    scope,
    accessExpiresAt: new Date(now + ACCESS_TTL_MS),
    refreshExpiresAt: new Date(now + REFRESH_TTL_MS),
  });
  return {
    access_token: accessToken,
    token_type: 'Bearer',
    expires_in: ACCESS_TTL_MS / 1000,
    refresh_token: refreshToken,
    scope,
  };
}

/** Housekeeping: rows that can never be used again. */
async function dropDeadRows() {
  await db
    .delete(oauthTokens)
    .where(
      or(
        lt(oauthTokens.refreshExpiresAt, sql`now()`),
        lt(oauthTokens.revokedAt, sql`now() - interval '1 day'`),
      ),
    );
  await db.delete(oauthCodes).where(lt(oauthCodes.expiresAt, sql`now() - interval '1 day'`));
}

/**
 * Held by whatever swaps a client's code or token for a new one, and by `disconnect`, so a disconnect
 * can't run between the two halves of a swap and miss the token about to be written.
 */
const lockClient = (tx: Executor, clientId: string) =>
  tx
    .select({ clientId: oauthClients.clientId })
    .from(oauthClients)
    .where(eq(oauthClients.clientId, clientId))
    .for('update');

const str = (v: unknown) => (typeof v === 'string' ? v : '');

/** `POST /oauth/token`: the authorization_code and refresh_token grants. */
export async function exchangeToken(body: Record<string, unknown>) {
  // A refusal is returned, not thrown, inside the transaction: a code or token presented with the
  // wrong details stays used up.
  const result = await db.transaction((tx) => swap(tx, body));
  if (result instanceof OAuthError) throw result;
  await dropDeadRows();
  return result;
}

async function swap(tx: Executor, body: Record<string, unknown>) {
  const grantType = str(body.grant_type);

  if (grantType === 'authorization_code') {
    const code = str(body.code);
    const [found] = await tx
      .select({ clientId: oauthCodes.clientId })
      .from(oauthCodes)
      .where(eq(oauthCodes.codeHash, hashToken(code)));
    if (found) await lockClient(tx, found.clientId);
    // Consuming the code is the first write, conditional on it being unused, so two concurrent
    // exchanges of one code can't both succeed.
    const [row] = await tx
      .update(oauthCodes)
      .set({ consumedAt: sql`now()` })
      .where(
        and(
          eq(oauthCodes.codeHash, hashToken(code)),
          isNull(oauthCodes.consumedAt),
          gt(oauthCodes.expiresAt, sql`now()`),
        ),
      )
      .returning();
    if (
      !code ||
      !row ||
      row.clientId !== str(body.client_id) ||
      row.redirectUri !== str(body.redirect_uri)
    ) {
      return new OAuthError('invalid_grant', 'Authorization code is invalid, expired or used');
    }
    if (!verifyPkce(body.code_verifier, row.codeChallenge)) {
      return new OAuthError('invalid_grant', 'code_verifier does not match code_challenge');
    }
    return issueTokens(tx, row);
  }

  if (grantType === 'refresh_token') {
    const refreshToken = str(body.refresh_token);
    const [found] = await tx
      .select({ clientId: oauthTokens.clientId })
      .from(oauthTokens)
      .where(eq(oauthTokens.refreshHash, hashToken(refreshToken)));
    if (found) await lockClient(tx, found.clientId);
    // Rotation: the old pair is revoked as the new one is issued.
    const [row] = await tx
      .update(oauthTokens)
      .set({ revokedAt: sql`now()` })
      .where(
        and(
          eq(oauthTokens.refreshHash, hashToken(refreshToken)),
          isNull(oauthTokens.revokedAt),
          gt(oauthTokens.refreshExpiresAt, sql`now()`),
        ),
      )
      .returning();
    // client_id is optional on refresh for public clients, but if sent it must match.
    if (!refreshToken || !row || (body.client_id && row.clientId !== str(body.client_id))) {
      return new OAuthError('invalid_grant', 'Refresh token is invalid, expired or revoked');
    }
    return issueTokens(tx, row);
  }

  return new OAuthError(
    'unsupported_grant_type',
    'grant_type must be authorization_code or refresh_token',
  );
}

/** RFC 7009. Always succeeds, so it can't be used to probe whether a token exists. */
export async function revokeToken(token: unknown) {
  if (typeof token !== 'string' || !token) return;
  const hash = hashToken(token);
  await db
    .update(oauthTokens)
    .set({ revokedAt: sql`now()` })
    .where(
      and(
        or(eq(oauthTokens.accessHash, hash), eq(oauthTokens.refreshHash, hash)),
        isNull(oauthTokens.revokedAt),
      ),
    );
}

/** The workspace a live access token is for, or null. Used by `/mcp`. */
export async function verifyAccessToken(token: string): Promise<Scope | null> {
  const [row] = await db
    .select({
      id: oauthTokens.id,
      workspaceId: oauthTokens.workspaceId,
      lastUsedAt: oauthTokens.lastUsedAt,
    })
    .from(oauthTokens)
    .where(
      and(
        eq(oauthTokens.accessHash, hashToken(token)),
        isNull(oauthTokens.revokedAt),
        gt(oauthTokens.accessExpiresAt, sql`now()`),
      ),
    );
  if (!row) return null;
  // For Settings' "last used"; once a minute is plenty, not on every tool call.
  if (!row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > 60_000) {
    await db
      .update(oauthTokens)
      .set({ lastUsedAt: sql`now()` })
      .where(eq(oauthTokens.id, row.id));
  }
  return { workspaceId: row.workspaceId };
}

// ── Settings ────────────────────────────────────────────────────────────────────

/** Apps holding a usable refresh token, for Settings → Connected apps. */
export async function listConnections(scope: Scope) {
  const rows = await db
    .select({
      clientId: oauthClients.clientId,
      name: oauthClients.clientName,
      connectedAt: oauthClients.createdAt,
      // Over every token the client held, so a refresh doesn't reset it.
      lastUsedAt: max(oauthTokens.lastUsedAt),
    })
    .from(oauthClients)
    .innerJoin(oauthTokens, eq(oauthTokens.clientId, oauthClients.clientId))
    .where(inWorkspace(oauthTokens, scope))
    .groupBy(oauthClients.clientId)
    .having(
      sql`bool_or(${oauthTokens.revokedAt} is null and ${oauthTokens.refreshExpiresAt} > now())`,
    )
    .orderBy(desc(oauthClients.createdAt));
  return rows;
}

/**
 * Disconnect: drops the app's codes and tokens for this workspace, and its registration when no other
 * workspace uses it, so it must ask again.
 */
export async function disconnect(clientId: string, scope: Scope) {
  await db.transaction(async (tx) => {
    await lockClient(tx, clientId);
    const dropped = await tx
      .delete(oauthTokens)
      .where(and(eq(oauthTokens.clientId, clientId), inWorkspace(oauthTokens, scope)))
      .returning({ id: oauthTokens.id });
    await tx
      .delete(oauthCodes)
      .where(and(eq(oauthCodes.clientId, clientId), inWorkspace(oauthCodes, scope)));
    if (!dropped.length) return;
    await tx
      .delete(oauthClients)
      .where(
        and(
          eq(oauthClients.clientId, clientId),
          sql`not exists (select 1 from ${oauthTokens} where ${oauthTokens.clientId} = ${clientId})`,
          sql`not exists (select 1 from ${oauthCodes} where ${oauthCodes.clientId} = ${clientId})`,
        ),
      );
  });
}
