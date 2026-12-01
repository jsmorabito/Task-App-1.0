/**
 * Sources that are the owner acting: the app itself, Obsidian (the owner editing the note, which
 * would otherwise flood the inbox on every autosave), a recurring template (the owner's own
 * scheduled automation), the in-app agent chat (the owner asked for those changes while watching)
 * and triage rules (the owner's own configuration). Everything else — Claude over MCP, webhooks,
 * other connectors — comes from outside: its activity is inbox news, and the issues it creates
 * start in triage (services/triage.ts).
 */
export const OWN_SOURCES: readonly string[] = [
  'user',
  'obsidian',
  'recurring',
  'agent-chat',
  // The owner's triage rules acting for them (services/triage-rules.ts).
  'triage-rule',
];

export const isOwnSource = (source: string) => OWN_SOURCES.includes(source);
