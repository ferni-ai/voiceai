/**
 * Frontier Distributed Metric & Sliding-Window Rate-Limit Route:
 * - POST /api/vibe/distributed-rate-limit — evaluates cross-replica sliding-window
 *   rate limits and records/snapshots TTL-bounded distributed counters.
 *
 * Mounted inside `handleVibeRoutes` after verified `getUserId(req)`.
 *
 * @module servers/api/routes/frontier-distributed-metrics
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { flagOn } from '../../../config/env-flag.js';
import {
  getDistributedTelemetryCoordinator,
  type RedisLikeStateClient,
} from '../../../services/platform/distributed-metrics-port.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

export async function handleFrontierDistributedMetricsRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  userId: string,
  redisClient?: RedisLikeStateClient
): Promise<boolean> {
  if (pathname !== '/api/vibe/distributed-rate-limit') return false;
  if (!flagOn('FRONTIER_EPISTEMIC_REPAIR')) return false;
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return true;
  }

  const parsed = await parseJsonBodySafe<unknown>(req, res);
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    if (!res.headersSent) sendJson(res, 400, { error: 'Invalid JSON body' });
    return true;
  }
  const body = parsed as Record<string, unknown>;
  const nowMs = isFiniteNum(body.nowMs) ? body.nowMs : 0;
  if (nowMs <= 0) {
    sendJson(res, 400, { error: 'nowMs must be a positive timestamp' });
    return true;
  }

  const coordinator = getDistributedTelemetryCoordinator(redisClient);
  let rateLimitDecision: Awaited<ReturnType<typeof coordinator.checkRateLimit>> | undefined;
  if (body.rateLimit !== undefined) {
    const rl = body.rateLimit as Record<string, unknown>;
    if (
      typeof rl !== 'object' ||
      rl === null ||
      typeof rl.bucket !== 'string' ||
      !isFiniteNum(rl.limit) ||
      !isFiniteNum(rl.windowMs)
    ) {
      sendJson(res, 400, { error: 'Invalid rateLimit payload' });
      return true;
    }
    rateLimitDecision = await coordinator.checkRateLimit(
      `${userId}:${rl.bucket.slice(0, 64)}`,
      rl.limit,
      rl.windowMs,
      nowMs
    );
  }

  let metricValue: number | undefined;
  if (body.metric !== undefined) {
    const m = body.metric as Record<string, unknown>;
    if (
      typeof m !== 'object' ||
      m === null ||
      typeof m.name !== 'string' ||
      !isFiniteNum(m.delta) ||
      !isFiniteNum(m.ttlMs)
    ) {
      sendJson(res, 400, { error: 'Invalid metric payload' });
      return true;
    }
    metricValue = await coordinator.recordMetric(
      `${userId}:${m.name.slice(0, 64)}`,
      m.delta,
      m.ttlMs,
      nowMs
    );
  }

  let snapshot: Readonly<Record<string, number>> | undefined;
  if (Array.isArray(body.snapshotNames)) {
    const names = body.snapshotNames
      .slice(0, 32)
      .filter((n): n is string => typeof n === 'string')
      .map((n) => `${userId}:${n.slice(0, 64)}`);
    snapshot = await coordinator.snapshotMetrics(names, nowMs);
  }

  sendJson(res, 200, {
    success: true,
    ...(rateLimitDecision ? { rateLimit: rateLimitDecision } : {}),
    ...(metricValue !== undefined ? { metricValue } : {}),
    ...(snapshot ? { snapshot } : {}),
  });
  return true;
}
