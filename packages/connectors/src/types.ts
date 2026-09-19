/** An issue as a connector sees it — no database ids, just what the outside world knows. */
export type ExternalIssueInput = {
  /** Stable id in the source system (message id, article url, ...). Dedupe key with the connector id. */
  externalId: string;
  url?: string;
  title: string;
  /** Markdown. */
  description?: string;
  /** Defaults to the first team. */
  teamKey?: string;
  /** 0 none, 1 urgent, 2 high, 3 medium, 4 low. */
  priority?: number;
  /** YYYY-MM-DD */
  dueDate?: string;
  /** Label names; created on demand. */
  labels?: string[];
  metadata?: Record<string, unknown>;
};

/** What the server hands to a connector. Connectors never touch the database directly. */
export interface ConnectorContext {
  /** Create the issue, or update title/description/url if this externalId was seen before. */
  upsertIssue(input: ExternalIssueInput): Promise<{ identifier: string; created: boolean }>;
  getState(): Promise<{ config: Record<string, unknown>; cursor: string | null }>;
  setState(patch: { config?: Record<string, unknown>; cursor?: string | null }): Promise<void>;
  log(message: string, meta?: unknown): void;
}

export type WebhookRequest = {
  headers: Headers;
  /** Parsed JSON when the body is JSON, otherwise the raw string. */
  body: unknown;
  rawBody: string;
};

export type WebhookResponse = { status?: number; body?: unknown };

export interface Connector {
  /** URL-safe and permanent — it's the dedupe namespace and the webhook path. */
  id: string;
  name: string;
  description?: string;
  /** Poll the external system. Triggered by POST /connectors/:id/pull (a scheduler comes later). */
  pull?(ctx: ConnectorContext): Promise<void>;
  /** Handle POST /webhooks/:id. */
  webhook?(req: WebhookRequest, ctx: ConnectorContext): Promise<WebhookResponse | void>;
}
