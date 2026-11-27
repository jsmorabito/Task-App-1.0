// Whether Claude Code can run on the owner's Claude plan here, for AGENT_PROVIDER=claude-code: a
// CLAUDE_CODE_OAUTH_TOKEN (from `claude setup-token`), or a live `claude login`. Asked of the CLI
// (`claude auth status --json`), cached briefly; null = can't tell (no `claude` on PATH, e.g. hosted).
import { execFile } from 'node:child_process';

export type ClaudeLogin = { loggedIn: boolean; expiresAt: string | null } | null;

const TTL_MS = 60_000;
let cached: { at: number; value: ClaudeLogin } | null = null;

/** Pure: read `claude auth status --json` output. */
export function parseAuthStatus(stdout: string, now = new Date()): ClaudeLogin {
  try {
    const status = JSON.parse(stdout) as { loggedIn?: unknown; loginExpiresAt?: unknown };
    if (typeof status.loggedIn !== 'boolean') return null;
    const expiresAt = typeof status.loginExpiresAt === 'string' ? status.loginExpiresAt : null;
    const expired = expiresAt !== null && new Date(expiresAt).getTime() <= now.getTime();
    return { loggedIn: status.loggedIn && !expired, expiresAt };
  } catch {
    return null;
  }
}

export async function claudeLogin(env: NodeJS.ProcessEnv = process.env): Promise<ClaudeLogin> {
  if (env.CLAUDE_CODE_OAUTH_TOKEN) return { loggedIn: true, expiresAt: null };
  if (cached && Date.now() - cached.at < TTL_MS) return cached.value;
  const value = await new Promise<ClaudeLogin>((resolve) => {
    execFile('claude', ['auth', 'status', '--json'], { timeout: 5000 }, (error, stdout) => {
      // A logged-out CLI still prints its status (and may exit non-zero); no CLI = can't tell.
      if (error && !stdout) return resolve(null);
      resolve(parseAuthStatus(stdout));
    });
  });
  cached = { at: Date.now(), value };
  return value;
}
