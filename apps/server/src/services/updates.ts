import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { env } from '../env';

// Settings → Server: this version, and the releases since. GitHub is asked when somebody opens that page,
// not on a timer, and is told nothing about this server.

const RELEASES = 'https://api.github.com/repos/jsmorabito/Task-App-1.0/releases?per_page=30';
const DAY = 86_400_000;
const HOUR = 3_600_000;

export type Release = { version: string; url: string; notes: string };
export type Updates = {
  current: string;
  status: 'off' | 'failed' | 'current' | 'outdated';
  /** Newest first. */
  newer: Release[];
};

const payload = z.array(
  z.object({
    tag_name: z.string(),
    html_url: z.url({ protocol: /^https$/ }),
    body: z.string().nullish(),
    draft: z.boolean(),
    prerelease: z.boolean(),
  }),
);

const parts = (version: string) => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(version)?.slice(1).map(Number);

/** Negative when `a` is the older one. */
function compare(a: number[], b: number[]) {
  const i = a.findIndex((n, at) => n !== b[at]);
  return i < 0 ? 0 : a[i]! - b[i]!;
}

/** The releases in GitHub's answer that are newer than `current`, newest first. */
export function newerReleases(answer: unknown, current: string): Release[] {
  const mine = parts(current);
  if (!mine) return [];
  return payload
    .parse(answer)
    .flatMap((r) => {
      const version = parts(r.tag_name);
      if (!version || r.draft || r.prerelease || compare(version, mine) <= 0) return [];
      return [{ version, url: r.html_url, notes: r.body ?? '' }];
    })
    .sort((a, b) => compare(b.version, a.version))
    .map((r) => ({ ...r, version: r.version.join('.') }));
}

export const currentVersion = z
  .object({ version: z.string() })
  .parse(
    JSON.parse(readFileSync(new URL('../../../../package.json', import.meta.url), 'utf8')),
  ).version;

async function check(): Promise<Updates> {
  try {
    const res = await fetch(RELEASES, {
      headers: { accept: 'application/vnd.github+json', 'user-agent': 'tasker' },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
    const newer = newerReleases(await res.json(), currentVersion);
    return { current: currentVersion, status: newer.length ? 'outdated' : 'current', newer };
  } catch (error) {
    console.error('Could not check for updates:', error instanceof Error ? error.message : error);
    return { current: currentVersion, status: 'failed', newer: [] };
  }
}

// The promise is kept, so pages opened at the same time share one request.
let last: { until: number; result: Promise<Updates> } | null = null;

export function getUpdates(): Promise<Updates> {
  if (env.UPDATE_CHECK === 'off') {
    return Promise.resolve({ current: currentVersion, status: 'off', newer: [] });
  }
  if (last && Date.now() < last.until) return last.result;
  // An hour, so a failure is tried again soon; a day once there is an answer.
  const asked = Date.now();
  const mine = { until: asked + HOUR, result: check() };
  last = mine;
  void mine.result.then(({ status }) => {
    if (status !== 'failed') mine.until = asked + DAY;
  });
  return mine.result;
}
