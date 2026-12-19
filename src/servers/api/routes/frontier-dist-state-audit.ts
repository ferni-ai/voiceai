/**
 * Frontier Admin Route: Distributed Multi-Replica State Hazard Auditor.
 *
 * Mounted behind `requireAdmin` at `POST /api/performance/distributed-state-audit`.
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { parseBody, sendError, sendJSON } from '../../../api/helpers.js';
// eslint-disable-next-line no-restricted-imports -- no tsconfig path alias for services
import {
  auditDistributedStateHazards,
  type DistributedStateAuditInput,
  type StateBackingKind,
  type StateDomainKind,
  type StateStoreDescriptor,
} from '../../../services/platform/distributed-state-auditor.js';

interface DistStateAuditBody {
  stores?: unknown;
  maxSafeUnboundedEntries?: number;
}

const VALID_BACKING = new Set<StateBackingKind>([
  'memory-map',
  'redis',
  'firestore',
  'bigquery',
  'stateless',
]);
const VALID_DOMAINS = new Set<StateDomainKind>([
  'rate-limiter',
  'session-state',
  'metrics-hub',
  'routing-cache',
  'caller-context',
  'general-cache',
]);

function parseSingleStore(item: unknown): StateStoreDescriptor | null {
  if (typeof item !== 'object' || item === null) return null;
  const c = item as Record<string, unknown>;
  if (
    typeof c.storeName !== 'string' ||
    typeof c.modulePath !== 'string' ||
    typeof c.domain !== 'string' ||
    !VALID_DOMAINS.has(c.domain as StateDomainKind) ||
    typeof c.backing !== 'string' ||
    !VALID_BACKING.has(c.backing as StateBackingKind) ||
    typeof c.maxReplicas !== 'number' ||
    typeof c.perCallerScoped !== 'boolean' ||
    typeof c.hasTtlEviction !== 'boolean'
  ) {
    return null;
  }
  return {
    storeName: c.storeName,
    modulePath: c.modulePath,
    domain: c.domain as StateDomainKind,
    backing: c.backing as StateBackingKind,
    maxReplicas: c.maxReplicas,
    perCallerScoped: c.perCallerScoped,
    hasTtlEviction: c.hasTtlEviction,
    maxEntriesCap: typeof c.maxEntriesCap === 'number' ? c.maxEntriesCap : undefined,
  };
}

function parseStores(raw: unknown): StateStoreDescriptor[] | null {
  if (!Array.isArray(raw)) return null;
  const stores: StateStoreDescriptor[] = [];
  for (const item of raw) {
    const parsed = parseSingleStore(item);
    if (!parsed) return null;
    stores.push(parsed);
  }
  return stores;
}

export async function handleFrontierDistStateAuditRoute(
  req: IncomingMessage,
  res: ServerResponse
): Promise<boolean> {
  const body = await parseBody<DistStateAuditBody>(req);
  if (body === null || typeof body !== 'object') {
    sendError(res, 'Request body must be valid JSON', 400);
    return true;
  }

  const stores = parseStores(body.stores);
  if (stores === null) {
    sendError(res, 'stores must be an array of StateStoreDescriptor records', 400);
    return true;
  }

  const input: DistributedStateAuditInput = {
    stores,
    maxSafeUnboundedEntries: body.maxSafeUnboundedEntries,
  };

  sendJSON(res, { report: auditDistributedStateHazards(input) });
  return true;
}
