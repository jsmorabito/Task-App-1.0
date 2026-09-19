import type { Connector } from '../types';

/**
 * POST /webhooks/generic
 *   { "title": "...", "source": "news", "externalId": "https://...", "url": "...",
 *     "description": "...", "priority": 2, "dueDate": "2026-10-01", "labels": ["reading"] }
 *
 * The lowest-effort integration: anything that can send an HTTP request (News keyword alerts,
 * Mail rules, Trainer reminders, shell scripts, n8n) can create tasks. `source` namespaces
 * `externalId`, so the same id from two apps never collides. Re-posting the same
 * source + externalId updates the existing issue instead of duplicating it.
 */
export const genericWebhook: Connector = {
  id: 'generic',
  name: 'Generic webhook',
  description: 'Create or update an issue from any JSON POST.',

  async webhook({ body }, ctx) {
    if (typeof body !== 'object' || body === null) {
      return { status: 400, body: { error: 'Expected a JSON object' } };
    }
    const b = body as Record<string, unknown>;
    if (typeof b.title !== 'string' || !b.title.trim()) {
      return { status: 400, body: { error: '`title` is required' } };
    }

    const source = typeof b.source === 'string' && b.source ? b.source : 'generic';
    // Without an externalId every post is a new issue.
    const externalId =
      typeof b.externalId === 'string' && b.externalId ? b.externalId : crypto.randomUUID();

    const result = await ctx.upsertIssue({
      externalId: `${source}:${externalId}`,
      title: b.title.trim(),
      url: typeof b.url === 'string' ? b.url : undefined,
      description: typeof b.description === 'string' ? b.description : undefined,
      teamKey: typeof b.teamKey === 'string' ? b.teamKey : undefined,
      priority: typeof b.priority === 'number' ? b.priority : undefined,
      dueDate: typeof b.dueDate === 'string' ? b.dueDate : undefined,
      labels: Array.isArray(b.labels)
        ? b.labels.filter((l): l is string => typeof l === 'string')
        : undefined,
      metadata: { source },
    });

    return { status: result.created ? 201 : 200, body: result };
  },
};
