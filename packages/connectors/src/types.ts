/** An issue as a connector sees it — no database internals, just what the outside world needs. */
export type ConnectorIssue = {
  /** Stable uuid. */
  id: string;
  /** Human identifier, e.g. "TSK-12". */
  identifier: string;
  teamKey: string;
  title: string;
  /** Markdown; '' when empty. */
  description: string;
  /** Workflow state name, e.g. "In Progress". */
  status: string;
  statusType: 'triage' | 'backlog' | 'unstarted' | 'started' | 'completed' | 'canceled';
  /** 0 none, 1 urgent, 2 high, 3 medium, 4 low. */
  priority: number;
  /** YYYY-MM-DD */
  dueDate: string | null;
  /** Fuzzy target (`2026-11`, `2026-Q4`, `2026-H2`, `2026`), independent of the due date. */
  targetDate: string | null;
  labels: string[];
  updatedAt: Date;
};

export type NewIssue = {
  title: string;
  description?: string;
  /** State name (case-insensitive). Defaults to the team's Todo. */
  status?: string;
  priority?: number;
  dueDate?: string;
  /** A month, quarter, half-year or year token; never a day. */
  targetDate?: string;
  labels?: string[];
  /** Defaults to the first team. */
  teamKey?: string;
};

/**
 * Omitted fields are unchanged; `null` clears description/dueDate/targetDate. `labels` replaces all
 * labels.
 */
export type IssuePatch = {
  title?: string;
  description?: string | null;
  status?: string;
  priority?: number;
  dueDate?: string | null;
  targetDate?: string | null;
  labels?: string[];
};

export type IssueChange = { type: 'upsert' | 'deleted'; id: string };

/** Shown on the Settings page. */
export type ConnectorStatus = {
  state: 'active' | 'disabled' | 'error';
  detail?: string;
};

/** An issue as an external system knows it — no database ids, just what the outside world knows. */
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
  /** The one workspace everything here reads and writes. `isFirst`: the one from before there were several. */
  workspace: { id: string; isFirst: boolean };
  /** Create the issue, or update title/description/url if this externalId was seen before. */
  upsertIssue(input: ExternalIssueInput): Promise<{ identifier: string; created: boolean }>;
  getState(): Promise<{ config: Record<string, unknown>; cursor: string | null }>;
  setState(patch: { config?: Record<string, unknown>; cursor?: string | null }): Promise<void>;
  log(message: string, meta?: unknown): void;

  /** Server environment (already loaded from .env). Connectors read their own settings from here. */
  env: Record<string, string | undefined>;
  setStatus(status: ConnectorStatus): void;

  /** The images in issue texts, where one is `![alt](/files/<id>)`. */
  images: {
    /** Null when it doesn't exist in this workspace. */
    read(id: string): Promise<ConnectorImage | null>;
    /** Stores one and returns its id, or null for a file that isn't an image the app takes. */
    create(bytes: Uint8Array): Promise<string | null>;
  };

  /** Direct access to issues, for connectors that mirror the whole task list (two-way sync). */
  issues: {
    /** Every live issue, except those in triage unless `includeTriage`. */
    list(opts?: { includeTriage?: boolean }): Promise<ConnectorIssue[]>;
    /** By uuid or identifier. Null when it doesn't exist. */
    get(ref: string): Promise<ConnectorIssue | null>;
    create(input: NewIssue): Promise<ConnectorIssue>;
    update(ref: string, patch: IssuePatch): Promise<ConnectorIssue>;
    /**
     * Fires for every create/update/delete, including ones made by other processes (the MCP
     * server, other connectors). Changes a connector makes itself come back through here too, so
     * handlers must be idempotent.
     */
    onChange(handler: (change: IssueChange) => void): () => void;
  };
}

/** An image as it is stored: PNG, JPEG, WebP or GIF. */
export type ConnectorImage = { bytes: Uint8Array; mime: string };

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
  /**
   * For a long-running connector: the environment variable naming the workspace it works in, by its
   * address. Unset means the first one; a wrong value shows as an error and the connector isn't started.
   */
  workspaceSetting?: string;
  /**
   * Long-running connectors start here, once, at server boot. Return a function that stops them.
   * Return nothing when it isn't running (disabled, misconfigured): the server only keeps a database
   * connection open for connectors that returned a stop function.
   * A throw marks the connector as errored; it never takes the server down.
   */
  start?(ctx: ConnectorContext): Promise<void | (() => void | Promise<void>)>;
  /** Poll / re-sync on demand. Triggered from Settings, POST /connectors/:id/pull, or after the DB listener reconnects. */
  pull?(ctx: ConnectorContext): Promise<void>;
  /** Handle POST /webhooks/:id. */
  webhook?(req: WebhookRequest, ctx: ConnectorContext): Promise<WebhookResponse | void>;
}
