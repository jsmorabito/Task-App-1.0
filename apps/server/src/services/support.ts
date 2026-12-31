import { REPO, supportIssue } from '@task-app/shared/support';
import { z } from 'zod';
import { refundAttempt, takeAttempt } from '../auth';
import { env } from '../env';
import { BadRequestError } from './errors';
import { currentVersion } from './updates';

// Contact support: files the message as a public issue, by whoever GITHUB_SUPPORT_TOKEN belongs to. It says
// nothing about who sent it or from which server.

const MAX_MESSAGES = 5;

/** `direct`: this server can file the issue itself. */
export const supportInfo = () => ({
  direct: Boolean(env.GITHUB_SUPPORT_TOKEN),
  version: currentVersion,
});

export async function sendSupport(
  userId: string,
  message: string,
  token = env.GITHUB_SUPPORT_TOKEN,
): Promise<{ url: string }> {
  if (!token) throw new BadRequestError("This server isn't set up to send messages");
  const key = `support:${userId}`;
  if (takeAttempt(key, MAX_MESSAGES)) {
    throw new BadRequestError('Too many messages. Try again in a few minutes.');
  }
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/issues`, {
      method: 'POST',
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${token}`,
        'user-agent': 'tasker',
      },
      body: JSON.stringify(supportIssue(message, currentVersion)),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
    const issue = z.object({ html_url: z.url({ protocol: /^https$/ }) }).parse(await res.json());
    return { url: issue.html_url };
  } catch (error) {
    refundAttempt(key);
    console.error('Could not send to support:', error instanceof Error ? error.message : error);
    throw new BadRequestError("Couldn't reach GitHub. Your message wasn't confirmed as sent.");
  }
}
