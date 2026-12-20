/**
 * Frontier Stateless RAM-Hazard Audit Route:
 * - POST /api/trust/analytics/ram-hazard-audit
 *
 * Mounted inside `handleTrustSystemsRoutes` AFTER `requireAuth(..., { requireAdmin: true })`
 * (since pathname starts with `/api/trust/analytics`) and rate-limiting.
 * Uses bounded `parseJsonBodySafe` (413/400 protection).
 *
 * @module api/frontier-ram-hazard
 */

import type { IncomingMessage, ServerResponse } from 'http';
import {
  auditStatelessRamHazards,
  type SourceModuleInput,
} from '../diagnostics/stateless-ram-hazard-auditor.js';
import { parseJsonBodySafe } from '../utils/ddos-protection.js';

const ROUTE_PATH = '/api/trust/analytics/ram-hazard-audit';
const MAX_MODULES = 60;
const MAX_CONTENT_CHARS = 32_000;

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function isModuleEntry(raw: unknown): raw is SourceModuleInput {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return false;
  const rec = raw as Record<string, unknown>;
  return (
    typeof rec.path === 'string' &&
    rec.path.length > 0 &&
    rec.path.length <= 256 &&
    typeof rec.content === 'string' &&
    rec.content.length <= MAX_CONTENT_CHARS
  );
}

export async function handleFrontierRamHazardRoute(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== ROUTE_PATH) return false;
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
  if (
    !Array.isArray(body.modules) ||
    body.modules.length > MAX_MODULES ||
    !body.modules.every(isModuleEntry)
  ) {
    sendJson(res, 400, {
      error: 'Expected modules[] (max 60) with bounded { path, content } entries',
    });
    return true;
  }

  const report = auditStatelessRamHazards({
    modules: body.modules,
    ...(typeof body.allowRedisBackedFallback === 'boolean'
      ? { allowRedisBackedFallback: body.allowRedisBackedFallback }
      : {}),
  });

  sendJson(res, 200, { success: true, report });
  return true;
}
