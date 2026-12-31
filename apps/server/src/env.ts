import { fileURLToPath } from 'node:url';
import { z } from 'zod';

// Load the repo-root .env when present. Real environment variables still win.
try {
  process.loadEnvFile(fileURLToPath(new URL('../../../.env', import.meta.url)));
} catch {
  // no .env file — defaults below apply
}

// Empty strings in .env (e.g. `API_TOKEN=`) count as unset.
const optional = z
  .string()
  .optional()
  .transform((v) => v || undefined);

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  DATABASE_URL: z.string().default('postgres://postgres:postgres@localhost:5434/taskapp'),
  // Hosted Postgres needs TLS. `no-verify` encrypts without checking the certificate; DATABASE_SSL_CA
  // (a PEM, or base64 of one) encrypts and verifies. See db/connection.ts.
  DATABASE_SSL: optional,
  DATABASE_SSL_CA: optional,
  // Supabase's session pooler caps concurrent connections; a small pool is plenty for one user.
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).default(10),
  PORT: z.coerce.number().default(4100),
  WEB_ORIGIN: z.string().default('http://localhost:3100'),
  // Absolute address of the web UI as MCP clients should link to it (e.g. https://tasks.example.com).
  // Unset: MCP issues carry no `url`. Never derived from a request's Host header.
  PUBLIC_BASE_URL: optional,
  API_TOKEN: optional,
  // The ?token= of the due-date calendar feed (/calendar.ics). Separate from API_TOKEN because it
  // travels in a URL that calendar apps store. Unset: derived from SESSION_SECRET (services/calendar.ts).
  CALENDAR_TOKEN: optional,
  // Sign-in for the web app. Unset = no login (fine on localhost); required in production.
  // OWNER_PASSWORD_HASH comes from `pnpm auth:hash`; SESSION_SECRET is any long random string.
  OWNER_PASSWORD_HASH: optional,
  SESSION_SECRET: optional,
  LLM_BASE_URL: z.string().default('http://localhost:11434/v1'),
  LLM_MODEL: optional,
  LLM_API_KEY: z.string().default('ollama'),
  // The in-app agent chat (lib/agent-model.ts). `openai-compatible` reuses LLM_BASE_URL/LLM_API_KEY
  // (AGENT_MODEL defaults to LLM_MODEL); `anthropic` needs ANTHROPIC_API_KEY and AGENT_MODEL;
  // `claude-code` runs through Claude Code on your Claude plan (AGENT_MODEL defaults to sonnet).
  AGENT_PROVIDER: z.preprocess(
    (v) => v || undefined, // empty in .env = unset, like the other settings
    z.enum(['openai-compatible', 'anthropic', 'claude-code']).default('openai-compatible'),
  ),
  AGENT_MODEL: optional,
  ANTHROPIC_API_KEY: optional,
  // Triage suggestions (services/triage-suggestions.ts) use the agent's model; `off` disables them.
  TRIAGE_SUGGESTIONS: z.preprocess((v) => v || undefined, z.enum(['on', 'off']).default('on')),
  // Whether Settings → Server may ask GitHub for new releases (services/updates.ts).
  UPDATE_CHECK: z.preprocess((v) => v || undefined, z.enum(['on', 'off']).default('on')),
  // Lets the support form file its GitHub issue itself (services/support.ts). Unset: it opens GitHub instead.
  GITHUB_SUPPORT_TOKEN: optional,
});

export const env = schema.parse(process.env);

export const isProduction = env.NODE_ENV === 'production';
export const authEnabled = Boolean(env.OWNER_PASSWORD_HASH);

// Fail closed: a production server must never come up unauthenticated because a variable was
// forgotten. (This also applies to anything that imports env, e.g. the stdio MCP server.)
const missing = [
  ...(isProduction ? (['OWNER_PASSWORD_HASH', 'API_TOKEN'] as const) : []),
  ...(isProduction || authEnabled ? (['SESSION_SECRET'] as const) : []),
].filter((key) => !env[key]);
if (missing.length > 0) {
  throw new Error(
    `Missing required setting(s): ${missing.join(', ')}. ` +
      'Generate OWNER_PASSWORD_HASH with `pnpm auth:hash`, and the others with `openssl rand -hex 32`.',
  );
}
if (env.SESSION_SECRET && env.SESSION_SECRET.length < 32) {
  throw new Error('SESSION_SECRET must be at least 32 characters (try `openssl rand -hex 32`).');
}
