// How to reach Postgres. Local Postgres needs nothing special; hosted providers (Supabase, Render)
// require TLS, and Supabase's certificate is signed by its own root CA rather than a public one,
// so a strict client rejects it unless it is given that CA.

export type PgSsl = false | { rejectUnauthorized: boolean; ca?: string };
export type PgConnection = { connectionString: string; ssl?: PgSsl };

/**
 * Drops `sslmode=…` from a connection string. node-postgres gives the URL priority over the
 * explicit `ssl` option, so leaving it in would silently override what we set below.
 */
export function withoutSslMode(url: string): string {
  return url
    .replace(/([?&])sslmode=[^&#]*(&?)/, (_match, lead: string, trail: string) =>
      trail ? lead : '',
    )
    .replace(/[?&]$/, '');
}

/** A PEM pasted as-is, with literal "\n" escapes (single-line env vars), or base64-encoded. */
function decodePem(value: string): string {
  const text = value.trim();
  return text.includes('BEGIN CERTIFICATE')
    ? text.replace(/\\n/g, '\n')
    : Buffer.from(text, 'base64').toString('utf8');
}

/**
 * - `ca` set          → encrypted AND verified against that CA (Supabase's prod-ca-2021.crt). Strongest.
 * - `ssl: no-verify`  → encrypted, certificate not checked. What most Supabase setups use.
 * - `ssl: disable`    → plaintext, for a database on a trusted private network.
 * - neither           → the connection string decides (`?sslmode=…`), as node-postgres normally does.
 */
export function pgConnection(
  url: string,
  options: { ssl?: string; ca?: string } = {},
): PgConnection {
  const { ssl, ca } = options;
  if (ca) {
    return {
      connectionString: withoutSslMode(url),
      ssl: { rejectUnauthorized: true, ca: decodePem(ca) },
    };
  }
  if (!ssl) return { connectionString: url };
  if (ssl === 'no-verify') {
    return { connectionString: withoutSslMode(url), ssl: { rejectUnauthorized: false } };
  }
  if (ssl === 'disable') return { connectionString: withoutSslMode(url), ssl: false };
  throw new Error(`DATABASE_SSL must be "no-verify" or "disable" (got "${ssl}")`);
}
