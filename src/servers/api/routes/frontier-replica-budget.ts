/**
 * Frontier Distributed Multi-Replica Budget Coordinator Route:
 * - POST /api/observability/replica-budget
 *
 * Mounted inside `handleObservabilitySreRoutes` AFTER verified admin auth (`requireAdmin`).
 */

import type { IncomingMessage, ServerResponse } from 'http';
// eslint-disable-next-line no-restricted-imports -- L5 route mounts pure replica coordinator directly
import {
  coordinateReplicaBudgets,
  type ReplicaCoordinationInput,
  type ReplicaWindowState,
} from '../../../services/platform/distributed-replica-coordinator.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function parseReplica(raw: unknown): ReplicaWindowState | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (
    typeof o.replicaId !== 'string' ||
    o.replicaId.trim().length === 0 ||
    o.replicaId.length > 128 ||
    !isFiniteNum(o.activeSessions) ||
    !isFiniteNum(o.windowCount) ||
    !isFiniteNum(o.lastHeartbeatMs)
  ) {
    return null;
  }
  return {
    replicaId: o.replicaId,
    activeSessions: o.activeSessions,
    windowCount: o.windowCount,
    lastHeartbeatMs: o.lastHeartbeatMs,
    capacityWeight: isFiniteNum(o.capacityWeight) ? o.capacityWeight : undefined,
  };
}

function parsePayload(body: Record<string, unknown>): ReplicaCoordinationInput | null {
  if (
    !isFiniteNum(body.globalLimitPerWindow) ||
    !isFiniteNum(body.windowMs) ||
    !Array.isArray(body.replicas) ||
    body.replicas.length > 500
  ) {
    return null;
  }
  const replicas: ReplicaWindowState[] = [];
  for (const item of body.replicas) {
    const rec = parseReplica(item);
    if (!rec) return null;
    replicas.push(rec);
  }
  return {
    globalLimitPerWindow: body.globalLimitPerWindow,
    windowMs: body.windowMs,
    nowMs: isFiniteNum(body.nowMs) ? body.nowMs : Date.now(),
    heartbeatTtlMs: isFiniteNum(body.heartbeatTtlMs) ? body.heartbeatTtlMs : undefined,
    replicas,
  };
}

export async function handleReplicaBudgetRoute(
  req: IncomingMessage,
  res: ServerResponse
): Promise<boolean> {
  const parsed = await parseJsonBodySafe<unknown>(req, res);
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    if (!res.headersSent) sendJson(res, 400, { error: 'Invalid JSON body' });
    return true;
  }
  const input = parsePayload(parsed as Record<string, unknown>);
  if (!input) {
    sendJson(res, 400, { error: 'Invalid replica coordination payload' });
    return true;
  }
  sendJson(res, 200, { success: true, plan: coordinateReplicaBudgets(input) });
  return true;
}
