/**
 * Sources that are a person acting: the app itself, Obsidian (editing the note) and the in-app agent chat
 * (they asked for the change while watching). No news to that person, so not in their inbox; what they
 * did is news to colleagues who follow the issue (services/inbox.ts).
 */
export const DIRECT_SOURCES: readonly string[] = ['user', 'obsidian', 'agent-chat'];

/**
 * Those, plus a recurring template and triage rules: the team's own configuration at work, which is news
 * to nobody. Everything else — Claude over MCP, webhooks, other connectors — comes from outside: its
 * activity is inbox news, and the issues it creates start in triage (services/triage.ts).
 */
export const OWN_SOURCES: readonly string[] = [
  ...DIRECT_SOURCES,
  'recurring',
  // services/triage-rules.ts
  'triage-rule',
];

export const isOwnSource = (source: string) => OWN_SOURCES.includes(source);
