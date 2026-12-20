/**
 * Frontier OpenTelemetry E2E Voice Trace Audit Route:
 * - POST /api/v1/admin/human-listening/otel-trace-audit
 *
 * Mounted inside `handleHumanListeningRoutes` (admin-authenticated by
 * `src/api/v1/admin/index.ts`). Uses bounded `parseJsonBodySafe` (413/400).
 *
 * @module api/frontier-otel-trace
 */

import type { IncomingMessage, ServerResponse } from 'http';
import {
  auditVoiceE2ETrace,
  type TraceTelemetryConfig,
  type VoiceTraceSpan,
} from '../observability/otel-e2e-trace-auditor.js';
import { parseJsonBodySafe } from '../utils/ddos-protection.js';

const ROUTE_PATH = '/api/v1/admin/human-listening/otel-trace-audit';
const MAX_SPANS = 200;
const VALID_STAGES = new Set<VoiceTraceSpan['stage']>([
  'browser.webrtc',
  'cloudrun.api',
  'livekit.room',
  'stt',
  'llm',
  'tool',
  'tts',
]);

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isNonEmptyStr(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0;
}

function isValidStage(v: unknown): v is VoiceTraceSpan['stage'] {
  return typeof v === 'string' && VALID_STAGES.has(v as VoiceTraceSpan['stage']);
}

function parseSingleSpan(raw: unknown): VoiceTraceSpan | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  if (
    !isNonEmptyStr(rec.spanId) ||
    !isNonEmptyStr(rec.traceId) ||
    !isValidStage(rec.stage) ||
    !isFiniteNum(rec.startMs) ||
    !isFiniteNum(rec.endMs)
  ) {
    return null;
  }
  const span: VoiceTraceSpan = {
    spanId: rec.spanId,
    traceId: rec.traceId,
    stage: rec.stage,
    startMs: rec.startMs,
    endMs: rec.endMs,
  };
  if (isNonEmptyStr(rec.parentSpanId)) span.parentSpanId = rec.parentSpanId;
  if (rec.status === 'ok' || rec.status === 'error') span.status = rec.status;
  return span;
}

function parseConfig(raw: unknown): TraceTelemetryConfig | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  if (
    typeof rec.otelExporterEnabled !== 'boolean' ||
    !isFiniteNum(rec.traceSampleRate) ||
    !isFiniteNum(rec.sentryTracesSampleRate)
  ) {
    return null;
  }
  return {
    otelExporterEnabled: rec.otelExporterEnabled,
    traceSampleRate: rec.traceSampleRate,
    sentryTracesSampleRate: rec.sentryTracesSampleRate,
  };
}

export async function handleFrontierOtelTraceRoute(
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
  const config = parseConfig(body.config);
  if (!Array.isArray(body.spans) || body.spans.length > MAX_SPANS || config === null) {
    sendJson(res, 400, {
      error:
        'Expected spans[] (max 200) and config { otelExporterEnabled, traceSampleRate, sentryTracesSampleRate }',
    });
    return true;
  }

  const spans: VoiceTraceSpan[] = [];
  for (const item of body.spans) {
    const span = parseSingleSpan(item);
    if (span === null) {
      sendJson(res, 400, { error: 'Invalid span entry in spans[]' });
      return true;
    }
    spans.push(span);
  }

  const report = auditVoiceE2ETrace({
    spans,
    config,
    ...(typeof body.toolInvoked === 'boolean' ? { toolInvoked: body.toolInvoked } : {}),
    ...(isFiniteNum(body.maxGapRatioPct) ? { maxGapRatioPct: body.maxGapRatioPct } : {}),
    ...(isFiniteNum(body.glassToGlassBudgetMs)
      ? { glassToGlassBudgetMs: body.glassToGlassBudgetMs }
      : {}),
  });

  sendJson(res, 200, { success: true, report });
  return true;
}
