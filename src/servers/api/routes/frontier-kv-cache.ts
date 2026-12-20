/**
 * Frontier KV-Cache Prefix Stability Audit Route:
 * - POST /api/v1/admin/model-config/kv-cache-audit
 *
 * Mounted inside `handleAdminModelConfigRoutes` AFTER `requireAdmin`.
 *
 * @module servers/api/routes/frontier-kv-cache
 */

import type { IncomingMessage, ServerResponse } from 'http';
import {
  auditKvCachePrefixStability,
  type PromptTurnSnapshot,
} from '../../../services/platform/kv-cache-prefix-auditor.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function parseTurn(raw: unknown): PromptTurnSnapshot | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  if (
    !isFiniteNumber(rec.turnIndex) ||
    typeof rec.staticSystemPrefix !== 'string' ||
    typeof rec.userProfilePrefix !== 'string' ||
    typeof rec.perTurnDelta !== 'string'
  ) {
    return null;
  }

  return {
    turnIndex: rec.turnIndex,
    staticSystemPrefix: rec.staticSystemPrefix,
    userProfilePrefix: rec.userProfilePrefix,
    perTurnDelta: rec.perTurnDelta,
  };
}

export async function handleFrontierKvCacheAuditRoute(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== '/api/v1/admin/model-config/kv-cache-audit') return false;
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
  if (typeof body.sessionId !== 'string' || body.sessionId.trim().length === 0) {
    sendJson(res, 400, { error: 'sessionId is required' });
    return true;
  }
  if (!Array.isArray(body.turns) || body.turns.length > 200) {
    sendJson(res, 400, { error: 'turns must be an array of at most 200 entries' });
    return true;
  }

  const turns: PromptTurnSnapshot[] = [];
  for (const rawTurn of body.turns) {
    const turn = parseTurn(rawTurn);
    if (turn === null) {
      sendJson(res, 400, { error: 'Invalid turn snapshot in turns array' });
      return true;
    }
    turns.push(turn);
  }

  const report = auditKvCachePrefixStability({
    sessionId: body.sessionId,
    turns,
    targetHitRate: isFiniteNumber(body.targetHitRate) ? body.targetHitRate : undefined,
    maxDeltaShare: isFiniteNumber(body.maxDeltaShare) ? body.maxDeltaShare : undefined,
  });
  sendJson(res, 200, { success: true, report });
  return true;
}
