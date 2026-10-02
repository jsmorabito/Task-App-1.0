import type { Context } from 'hono';

/**
 * The origin the client used to reach us. Behind a proxy (Render, Tailscale serve, Vite's dev
 * proxy) the request URL is the internal one, so prefer what the proxy says the client asked for.
 */
export function publicOrigin(c: Context): string {
  const url = new URL(c.req.url);
  const proto =
    c.req.header('x-forwarded-proto')?.split(',')[0]?.trim() || url.protocol.slice(0, -1);
  const host = c.req.header('x-forwarded-host')?.split(',')[0]?.trim() || url.host;
  return `${proto}://${host}`;
}
