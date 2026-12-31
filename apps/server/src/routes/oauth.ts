import { Hono, type Context } from 'hono';
import { env } from '../env';
import { publicOrigin } from '../lib/public-origin';
import { NotFoundError } from '../services/errors';
import {
  checkAuthorizeRequest,
  exchangeToken,
  OAuthError,
  registerClient,
  revokeToken,
} from '../services/oauth';
import { OAUTH_SCOPE, workspaceOfResource } from '../services/oauth-core';
import { isSlug } from '../services/workspaces';

/**
 * The public OAuth surface for remote MCP clients (see services/oauth.ts). Mounted only with
 * API_TOKEN set, like /mcp itself — without it there is no remote MCP to authorize.
 */
export const oauthRoutes = new Hono();

/** The MCP endpoint, of one workspace or (without a slug) of whichever the token is for. */
const mcpAddress = (origin: string, slug?: string) => `${origin}/mcp${slug ? `/${slug}` : ''}`;

/** The web app's consent page. Same origin as the API (production, and Vite's proxy in dev). */
export const CONSENT_PATH = '/connect';

const noStore = { 'Cache-Control': 'no-store', Pragma: 'no-cache' };

/** OAuth clients POST form-encoded bodies (RFC 6749 §4.1.3); accept JSON too. */
async function readBody(c: Context): Promise<Record<string, unknown>> {
  if (c.req.header('content-type')?.includes('application/json')) {
    const body = await c.req.json().catch(() => null);
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  }
  return (await c.req.parseBody().catch(() => ({}))) as Record<string, unknown>;
}

/** One line per connect step, so a failed connection can be traced. Never a code or a token. */
const log = (step: string, result: string) => console.log(`oauth: ${step} ${result}`);

function oauthError(c: Context, step: string, error: unknown) {
  if (error instanceof OAuthError) {
    log(step, `refused (${error.code}: ${error.message})`);
    return c.json({ error: error.code, error_description: error.message }, error.status, noStore);
  }
  throw error;
}

if (env.API_TOKEN) {
  // ── discovery (RFC 9728, RFC 8414) ─────────────────────────────────────────────
  // MCP clients first try the path-suffixed form (…/oauth-protected-resource/mcp).
  // Each workspace's address (/mcp/<slug>) has its own; whether that workspace exists isn't told.
  const resourceMetadata = (c: Context) => {
    const origin = publicOrigin(c);
    const slug = c.req.param('slug');
    if (slug !== undefined && !isSlug(slug)) return c.json({ error: 'not_found' }, 404);
    return c.json({
      resource: mcpAddress(origin, slug),
      authorization_servers: [slug ? mcpAddress(origin, slug) : origin],
      scopes_supported: [OAUTH_SCOPE],
      bearer_methods_supported: ['header'],
    });
  };
  oauthRoutes.get('/.well-known/oauth-protected-resource', resourceMetadata);
  oauthRoutes.get('/.well-known/oauth-protected-resource/mcp/:slug?', resourceMetadata);

  // A workspace's address is an issuer of its own, whose sign-in page knows the workspace: not every
  // client sends the `resource` that would say it.
  const serverMetadata = (c: Context) => {
    const origin = publicOrigin(c);
    const slug = c.req.param('slug');
    if (slug !== undefined && !isSlug(slug)) return c.json({ error: 'not_found' }, 404);
    return c.json({
      issuer: slug ? mcpAddress(origin, slug) : origin,
      authorization_endpoint: `${origin}/oauth/authorize${slug ? `/${slug}` : ''}`,
      token_endpoint: `${origin}/oauth/token`,
      registration_endpoint: `${origin}/oauth/register`,
      revocation_endpoint: `${origin}/oauth/revoke`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      revocation_endpoint_auth_methods_supported: ['none'],
      scopes_supported: [OAUTH_SCOPE],
    });
  };
  oauthRoutes.get('/.well-known/oauth-authorization-server', serverMetadata);
  oauthRoutes.get('/.well-known/oauth-authorization-server/mcp/:slug', serverMetadata);

  // ── registration (RFC 7591) ────────────────────────────────────────────────────
  oauthRoutes.post('/oauth/register', async (c) => {
    try {
      const client = await registerClient(await readBody(c));
      log('register', 'ok');
      return c.json(client, 201, noStore);
    } catch (error) {
      return oauthError(c, 'register', error);
    }
  });

  // ── authorization ──────────────────────────────────────────────────────────────
  // Checked here, then handed to the web app's consent page, which needs the owner's session.
  oauthRoutes.get('/oauth/authorize/:slug?', async (c) => {
    const slug = c.req.param('slug');
    if (slug !== undefined && !isSlug(slug)) return c.text("Can't connect: unknown address", 404);
    const q = c.req.query();
    const request = {
      clientId: q.client_id ?? '',
      redirectUri: q.redirect_uri ?? '',
      codeChallenge: q.code_challenge ?? '',
      codeChallengeMethod: q.code_challenge_method ?? '',
      responseType: q.response_type ?? '',
      state: q.state,
    };
    let error: string | null;
    try {
      ({ error } = await checkAuthorizeRequest(request));
    } catch (e) {
      // A bad client or redirect URI: say so here, never redirect to an untrusted address.
      const message = e instanceof Error ? e.message : 'Invalid request';
      log('authorize', `refused (${message})`);
      return c.text(`Can't connect: ${message}`, e instanceof NotFoundError ? 404 : 400);
    }
    log('authorize', error ? `refused (${error})` : 'ok, asking for consent');
    if (error) {
      const back = new URL(request.redirectUri);
      back.searchParams.set('error', error);
      if (request.state) back.searchParams.set('state', request.state);
      return c.redirect(back.href);
    }
    const consent = new URLSearchParams();
    for (const [key, value] of Object.entries(q)) if (value) consent.set(key, value);
    if (slug && !workspaceOfResource(q.resource)) {
      consent.set('resource', mcpAddress(publicOrigin(c), slug));
    }
    return c.redirect(`${CONSENT_PATH}?${consent}`);
  });

  // ── tokens ─────────────────────────────────────────────────────────────────────
  oauthRoutes.post('/oauth/token', async (c) => {
    const body = await readBody(c);
    const step = `token ${body.grant_type === 'refresh_token' ? 'refresh' : 'exchange'}`;
    try {
      const tokens = await exchangeToken(body);
      log(step, 'ok');
      return c.json(tokens, 200, noStore);
    } catch (error) {
      return oauthError(c, step, error);
    }
  });

  oauthRoutes.post('/oauth/revoke', async (c) => {
    await revokeToken((await readBody(c)).token);
    return c.body(null, 200);
  });
}
