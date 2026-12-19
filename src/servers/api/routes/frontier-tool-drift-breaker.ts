/**
 * HTTP endpoint for the Real-Time Hallucination & Tool-Schema Drift Circuit Breaker.
 *
 * Route: POST /api/frontier/tool-drift-breaker
 *
 * @module servers/api/routes/frontier-tool-drift-breaker
 */

import type { IncomingMessage, ServerResponse } from 'node:http';
import { requireAdmin } from '../../../api/auth-middleware.js';
import { parseBodySafe } from '../../../utils/ddos-protection.js';
// eslint-disable-next-line no-restricted-imports -- L5 route mounts pure tool drift circuit breaker directly
import {
  DEFAULT_TOOL_DRIFT_POLICY,
  evaluateToolDriftBreaker,
  type ToolDriftBreakerPolicy,
  type ToolDriftTelemetryWindow,
} from '../../../services/platform/tool-drift-circuit-breaker.js';

const TOOL_DRIFT_BREAKER_PATH = '/api/frontier/tool-drift-breaker';
const VALID_STATES = new Set(['closed', 'degraded_shadow', 'half_open', 'open']);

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

function parseWindow(raw: Record<string, unknown>): ToolDriftTelemetryWindow | null {
  const toolId = typeof raw.toolId === 'string' && raw.toolId.trim() ? raw.toolId.trim() : null;
  const stateRaw = typeof raw.currentState === 'string' ? raw.currentState : 'closed';
  const totalInvocations = readNumber(raw, 'totalInvocations');
  const schemaValidationFailures = readNumber(raw, 'schemaValidationFailures');
  const emptyOrMalformedResults = readNumber(raw, 'emptyOrMalformedResults');
  const consecutiveFailures = readNumber(raw, 'consecutiveFailures');
  const currentP95LatencyMs = readNumber(raw, 'currentP95LatencyMs');
  const baselineP95LatencyMs = readNumber(raw, 'baselineP95LatencyMs');

  if (
    toolId === null ||
    !VALID_STATES.has(stateRaw) ||
    totalInvocations === null ||
    schemaValidationFailures === null ||
    emptyOrMalformedResults === null ||
    consecutiveFailures === null ||
    currentP95LatencyMs === null ||
    baselineP95LatencyMs === null
  ) {
    return null;
  }

  return {
    toolId,
    currentState: stateRaw as ToolDriftTelemetryWindow['currentState'],
    totalInvocations,
    schemaValidationFailures,
    emptyOrMalformedResults,
    consecutiveFailures,
    currentP95LatencyMs,
    baselineP95LatencyMs,
    openedAtMs: readNumber(raw, 'openedAtMs'),
    nowMs: readNumber(raw, 'nowMs') ?? Date.now(),
  };
}

function parsePolicy(raw: unknown): ToolDriftBreakerPolicy {
  if (!isRecord(raw)) return DEFAULT_TOOL_DRIFT_POLICY;
  return {
    minSampleSize: readNumber(raw, 'minSampleSize') ?? DEFAULT_TOOL_DRIFT_POLICY.minSampleSize,
    shadowSchemaFailureRate:
      readNumber(raw, 'shadowSchemaFailureRate') ??
      DEFAULT_TOOL_DRIFT_POLICY.shadowSchemaFailureRate,
    openSchemaFailureRate:
      readNumber(raw, 'openSchemaFailureRate') ?? DEFAULT_TOOL_DRIFT_POLICY.openSchemaFailureRate,
    openEmptyResultRate:
      readNumber(raw, 'openEmptyResultRate') ?? DEFAULT_TOOL_DRIFT_POLICY.openEmptyResultRate,
    maxConsecutiveFailures:
      readNumber(raw, 'maxConsecutiveFailures') ?? DEFAULT_TOOL_DRIFT_POLICY.maxConsecutiveFailures,
    p95RegressionShadowMultiplier:
      readNumber(raw, 'p95RegressionShadowMultiplier') ??
      DEFAULT_TOOL_DRIFT_POLICY.p95RegressionShadowMultiplier,
    p95RegressionOpenMultiplier:
      readNumber(raw, 'p95RegressionOpenMultiplier') ??
      DEFAULT_TOOL_DRIFT_POLICY.p95RegressionOpenMultiplier,
    openCooldownMs: readNumber(raw, 'openCooldownMs') ?? DEFAULT_TOOL_DRIFT_POLICY.openCooldownMs,
  };
}

export async function handleFrontierToolDriftBreakerRoute(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== TOOL_DRIFT_BREAKER_PATH) return false;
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

  const window = parseWindow(body);
  if (!window) {
    sendJson(res, 400, { error: 'Missing required numeric tool-drift telemetry fields' });
    return true;
  }

  const decision = evaluateToolDriftBreaker(window, parsePolicy(body.policy));
  sendJson(res, 200, { decision });
  return true;
}
