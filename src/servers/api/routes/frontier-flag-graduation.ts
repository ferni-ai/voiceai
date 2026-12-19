/**
 * Frontier Feature-Flag Graduation Analyzer Route:
 * - POST /api/v1/admin/flag-graduation
 *
 * Mounted inside `handleAdminRoutes` (`src/api/v1/admin/index.ts`) AFTER
 * verified admin auth (`requireAdmin`).
 */

import type { IncomingMessage, ServerResponse } from 'http';
// eslint-disable-next-line no-restricted-imports -- L5 route mounts pure flag graduation analyzer directly
import {
  analyzeFlagGraduations,
  type FlagCategory,
  type FlagGraduationOptions,
  type FlagTelemetryRecord,
} from '../../../services/platform/flag-graduation-analyzer.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';

const VALID_CATEGORIES = new Set<FlagCategory>(['experiment', 'rollout', 'killswitch', 'ops']);

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function parseFlagRecord(raw: unknown): FlagTelemetryRecord | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (
    typeof o.name !== 'string' ||
    o.name.trim().length === 0 ||
    o.name.length > 128 ||
    typeof o.category !== 'string' ||
    !VALID_CATEGORIES.has(o.category as FlagCategory) ||
    typeof o.defaultEnabled !== 'boolean' ||
    !isFiniteNum(o.enabledCallRatio) ||
    !isFiniteNum(o.daysSinceLastToggle) ||
    !isFiniteNum(o.callSites) ||
    !isFiniteNum(o.guardrailRegressionCount)
  ) {
    return null;
  }
  return {
    name: o.name,
    category: o.category as FlagCategory,
    defaultEnabled: o.defaultEnabled,
    enabledCallRatio: o.enabledCallRatio,
    daysSinceLastToggle: o.daysSinceLastToggle,
    callSites: o.callSites,
    guardrailRegressionCount: o.guardrailRegressionCount,
  };
}

function parseOptions(raw: unknown): FlagGraduationOptions | undefined {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const o = raw as Record<string, unknown>;
  return {
    minStableDays: isFiniteNum(o.minStableDays) ? o.minStableDays : undefined,
    graduateRatioThreshold: isFiniteNum(o.graduateRatioThreshold)
      ? o.graduateRatioThreshold
      : undefined,
    removeRatioThreshold: isFiniteNum(o.removeRatioThreshold) ? o.removeRatioThreshold : undefined,
    bigQueryActiveCap: isFiniteNum(o.bigQueryActiveCap) ? o.bigQueryActiveCap : undefined,
  };
}

export async function handleFlagGraduationRoute(
  req: IncomingMessage,
  res: ServerResponse
): Promise<boolean> {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed', allowedMethods: ['POST'] });
    return true;
  }

  const parsed = await parseJsonBodySafe<unknown>(req, res);
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    if (!res.headersSent) sendJson(res, 400, { error: 'Invalid JSON body' });
    return true;
  }

  const body = parsed as Record<string, unknown>;
  if (!Array.isArray(body.flags) || body.flags.length > 1000) {
    sendJson(res, 400, { error: 'flags must be an array of up to 1000 flag telemetry records' });
    return true;
  }

  const flags: FlagTelemetryRecord[] = [];
  for (const item of body.flags) {
    const rec = parseFlagRecord(item);
    if (!rec) {
      sendJson(res, 400, { error: 'Invalid flag telemetry record' });
      return true;
    }
    flags.push(rec);
  }

  const report = analyzeFlagGraduations(flags, parseOptions(body.options));
  sendJson(res, 200, { success: true, report });
  return true;
}
