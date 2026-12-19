/**
 * HTTP endpoint for the Multi-Replica Distributed State & Rate-Limit Lease Coordinator.
 *
 * Route: POST /api/frontier/distributed-lease
 *
 * @module servers/api/routes/frontier-distributed-lease
 */

import type { IncomingMessage, ServerResponse } from 'node:http';
import { requireAdmin } from '../../../api/auth-middleware.js';
import { parseBodySafe } from '../../../utils/ddos-protection.js';
// eslint-disable-next-line no-restricted-imports -- L5 route mounts pure distributed lease coordinator directly
import {
  evaluateDistributedLeaseCoordination,
  type DistributedLeaseState,
  type LeaseAcquisitionRequest,
  type SlidingWindowRateState,
} from '../../../services/platform/distributed-lease-coordinator.js';

const LEASE_COORDINATOR_PATH = '/api/frontier/distributed-lease';

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readNumber(obj: Record<string, unknown>, key: string): number | null {
  const val = obj[key];
  return typeof val === 'number' && Number.isFinite(val) ? val : null;
}

function parseLeaseState(raw: unknown): DistributedLeaseState | null {
  if (!isRecord(raw)) return null;
  const resourceKey =
    typeof raw.resourceKey === 'string' && raw.resourceKey.trim() ? raw.resourceKey.trim() : null;
  const holderReplicaId =
    raw.holderReplicaId === null
      ? null
      : typeof raw.holderReplicaId === 'string' && raw.holderReplicaId.trim()
        ? raw.holderReplicaId.trim()
        : undefined;
  const fencingToken = readNumber(raw, 'fencingToken');
  const expiresAtMs = readNumber(raw, 'expiresAtMs');

  if (
    resourceKey === null ||
    holderReplicaId === undefined ||
    fencingToken === null ||
    expiresAtMs === null
  ) {
    return null;
  }
  return { resourceKey, holderReplicaId, fencingToken, expiresAtMs };
}

function parseRequest(raw: unknown): LeaseAcquisitionRequest | null {
  if (!isRecord(raw)) return null;
  const replicaId =
    typeof raw.replicaId === 'string' && raw.replicaId.trim() ? raw.replicaId.trim() : null;
  const requestedTtlMs = readNumber(raw, 'requestedTtlMs');
  const nowMs = readNumber(raw, 'nowMs') ?? Date.now();
  const presented = readNumber(raw, 'presentedFencingToken');
  if (replicaId === null || requestedTtlMs === null) return null;

  return {
    replicaId,
    requestedTtlMs,
    nowMs,
    ...(presented !== null ? { presentedFencingToken: presented } : {}),
  };
}

function parseRateState(raw: unknown): SlidingWindowRateState | null {
  if (!isRecord(raw)) return null;
  const windowStartMs = readNumber(raw, 'windowStartMs');
  const windowDurationMs = readNumber(raw, 'windowDurationMs');
  const currentCount = readNumber(raw, 'currentCount');
  const previousWindowCount = readNumber(raw, 'previousWindowCount');
  const hardLimit = readNumber(raw, 'hardLimit');
  const softLimitRatio = readNumber(raw, 'softLimitRatio') ?? 0.8;

  if (
    windowStartMs === null ||
    windowDurationMs === null ||
    currentCount === null ||
    previousWindowCount === null ||
    hardLimit === null
  ) {
    return null;
  }
  return {
    windowStartMs,
    windowDurationMs,
    currentCount,
    previousWindowCount,
    hardLimit,
    softLimitRatio,
  };
}

export async function handleFrontierDistributedLeaseRoute(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== LEASE_COORDINATOR_PATH) return false;
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Use POST' });
    return true;
  }
  if (!(await requireAdmin(req, res))) return true;

  const parsed = await parseBodySafe(req, res, { maxSize: 8192 });
  if (!parsed) return true;

  let body: unknown;
  try {
    body = JSON.parse(parsed.body || '{}');
  } catch {
    sendJson(res, 400, { error: 'Invalid JSON body' });
    return true;
  }
  if (!isRecord(body)) {
    sendJson(res, 400, { error: 'Expected JSON object payload' });
    return true;
  }

  const lease = parseLeaseState(body.lease);
  const request = parseRequest(body.request);
  const rate = parseRateState(body.rate);
  if (!lease || !request || !rate) {
    sendJson(res, 400, { error: 'Missing or invalid lease, request, or rate payload fields' });
    return true;
  }

  const result = evaluateDistributedLeaseCoordination(lease, request, rate);
  sendJson(res, 200, { result });
  return true;
}
