import { genericWebhook } from './connectors/generic-webhook';
import { createObsidianConnector } from './connectors/obsidian';
import type { Connector } from './types';

export * from './types';

// Register new connectors here.
const connectors: Connector[] = [genericWebhook, createObsidianConnector()];

export const listConnectors = () => connectors;
export const getConnector = (id: string) => connectors.find((c) => c.id === id);
