/**
 * Admin route handler for OpenTelemetry End-to-End Voice Turn Trace Correlation.
 *
 * Route: POST /api/metrics/voice-trace-correlate
 * Caller MUST have already passed `requireAdmin`.
 */

import type { IncomingMessage, ServerResponse } from 'http';

import { parseBody, sendError, sendJSON } from '../../../api/helpers.js';
// eslint-disable-next-line no-restricted-imports -- no tsconfig path alias for services
import {
  correlateVoiceTurnTrace,
  parseW3CTraceparent,
  type VoicePipelineStage,
  type VoiceTraceSloPolicy,
  type VoiceTraceSpan,
} from '../../../services/platform/voice-otel-trace-correlator.js';

const VALID_STAGES = new Set<VoicePipelineStage>([
  'webrtc_ingress',
  'cloud_run',
  'livekit',
  'stt',
  'llm_ttft',
  'tool_exec',
  'tts_ttfa',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readNum(obj: Record<string, unknown>, key: string): number | null {
  const val = obj[key];
  return typeof val === 'number' && Number.isFinite(val) ? val : null;
}

function parseSpan(raw: unknown): VoiceTraceSpan | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.spanId !== 'string' || raw.spanId.trim() === '') return null;
  if (typeof raw.traceId !== 'string' || raw.traceId.trim() === '') return null;
  if (typeof raw.stage !== 'string' || !VALID_STAGES.has(raw.stage as VoicePipelineStage)) {
    return null;
  }
  const startMs = readNum(raw, 'startMs');
  const endMs = readNum(raw, 'endMs');
  if (startMs === null || endMs === null) return null;
  const parentSpanId =
    typeof raw.parentSpanId === 'string' && raw.parentSpanId.trim() !== ''
      ? raw.parentSpanId.trim()
      : null;
  const status = raw.status === 'error' ? 'error' : 'ok';
  return {
    spanId: raw.spanId.trim(),
    parentSpanId,
    traceId: raw.traceId.trim(),
    stage: raw.stage as VoicePipelineStage,
    startMs,
    endMs,
    status,
  };
}

function parsePolicy(raw: unknown): VoiceTraceSloPolicy {
  const obj = isRecord(raw) ? raw : {};
  const target = readNum(obj, 'targetGlassToGlassMs') ?? 450;
  const rawBudgets = isRecord(obj.stageBudgetsMs) ? obj.stageBudgetsMs : {};
  const stageBudgetsMs: Partial<Record<VoicePipelineStage, number>> = {};
  for (const stage of VALID_STAGES) {
    const b = readNum(rawBudgets, stage);
    if (b !== null) stageBudgetsMs[stage] = b;
  }
  return { targetGlassToGlassMs: target, stageBudgetsMs };
}

export async function handleFrontierOtelCorrelatorRoute(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  const body = await parseBody<Record<string, unknown>>(req);
  if (!isRecord(body) || !Array.isArray(body.spans)) {
    sendError(res, 'Request body must include a spans array', 400);
    return;
  }

  const spans = body.spans.map(parseSpan).filter((s): s is VoiceTraceSpan => s !== null);
  if (spans.length !== body.spans.length) {
    sendError(res, 'Every span must include spanId, traceId, valid stage, startMs, and endMs', 400);
    return;
  }

  const headerTraceparent =
    typeof req.headers.traceparent === 'string' ? req.headers.traceparent : undefined;
  const traceparent = typeof body.traceparent === 'string' ? body.traceparent : headerTraceparent;
  const parsedTraceparent = parseW3CTraceparent(traceparent);
  const report = correlateVoiceTurnTrace(traceparent, spans, parsePolicy(body.policy));
  sendJSON(res, { ...report, parsedTraceparent });
}
