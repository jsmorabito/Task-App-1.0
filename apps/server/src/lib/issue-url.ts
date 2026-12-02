// A link to an issue in the web UI, for MCP clients. Built from one configured base URL
// (PUBLIC_BASE_URL), never from a request's Host header: an MCP client may reach the server by a
// different address than the browser does. The identifier stays in the path so the link survives
// title renames (and, via the team history, identifier changes).
const IDENTIFIER = /^[A-Za-z0-9]+-\d+$/;

/** The issue's absolute URL, or undefined when no (valid) base URL is configured. */
export function issueUrl(baseUrl: string | undefined, identifier: string): string | undefined {
  if (!baseUrl) return undefined;
  let base: URL;
  try {
    base = new URL(baseUrl);
  } catch {
    return undefined;
  }
  if (base.protocol !== 'http:' && base.protocol !== 'https:') return undefined;
  return `${base.origin}${base.pathname.replace(/\/+$/, '')}/issue/${encodeURIComponent(identifier)}`;
}

/**
 * Copy of a tool result with `url` added to every issue object in it, nested ones included
 * (children, parent, relations). An issue object is one with a string `identifier` like `TSK-12`
 * and a string `title`. Without a base URL the result is returned as is.
 */
export function withIssueUrls<T>(data: T, baseUrl: string | undefined): T {
  if (!baseUrl) return data;
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (v === null || typeof v !== 'object' || v instanceof Date) return v;
    const out: Record<string, unknown> = {};
    for (const [k, child] of Object.entries(v)) out[k] = walk(child);
    const { identifier, title } = out;
    if (
      typeof identifier === 'string' &&
      typeof title === 'string' &&
      IDENTIFIER.test(identifier)
    ) {
      const url = issueUrl(baseUrl, identifier);
      if (url) out.url = url;
    }
    return out;
  };
  return walk(data) as T;
}
