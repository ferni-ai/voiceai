/**
 * Frontier Admin Route: OpenTelemetry End-to-End Voice Trace Span Correlator.
 *
 * Mounted behind `requireAdmin` at `POST /api/crash-report/otel-trace-correlate`.
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { parseBody, sendError, sendJSON } from '../../../api/helpers.js';
// eslint-disable-next-line no-restricted-imports -- no tsconfig path alias for services
import {
  correlateVoiceTrace,
  type VoiceTraceCorrelationInput,
  type VoiceTraceSpan,
  type VoiceTraceStage,
} from '../../../services/platform/otel-voice-trace-correlator.js';

interface OtelTraceBody {
  traceparent?: unknown;
  spans?: unknown;
  glassToGlassBudgetMs?: number;
  requiredStages?: unknown;
}

const VALID_STAGES = new Set<VoiceTraceStage>([
  'webrtc',
  'cloud-run',
  'livekit',
  'stt',
  'llm',
  'tool',
  'tts',
]);

function parseSingleSpan(item: unknown): VoiceTraceSpan | null {
  if (typeof item !== 'object' || item === null) return null;
  const c = item as Record<string, unknown>;
  if (
    typeof c.spanId !== 'string' ||
    typeof c.traceId !== 'string' ||
    typeof c.stage !== 'string' ||
    !VALID_STAGES.has(c.stage as VoiceTraceStage) ||
    typeof c.startMs !== 'number' ||
    typeof c.endMs !== 'number' ||
    (c.status !== 'ok' && c.status !== 'error')
  ) {
    return null;
  }
  return {
    spanId: c.spanId,
    parentSpanId: typeof c.parentSpanId === 'string' ? c.parentSpanId : null,
    traceId: c.traceId,
    stage: c.stage as VoiceTraceStage,
    startMs: c.startMs,
    endMs: c.endMs,
    status: c.status,
  };
}

function parseSpans(raw: unknown): VoiceTraceSpan[] | null {
  if (!Array.isArray(raw)) return null;
  const spans: VoiceTraceSpan[] = [];
  for (const item of raw) {
    const parsed = parseSingleSpan(item);
    if (!parsed) return null;
    spans.push(parsed);
  }
  return spans;
}

export async function handleFrontierOtelTraceRoute(
  req: IncomingMessage,
  res: ServerResponse
): Promise<boolean> {
  const body = await parseBody<OtelTraceBody>(req);
  if (body === null || typeof body !== 'object' || typeof body.traceparent !== 'string') {
    sendError(res, 'Request body must include traceparent string and spans array', 400);
    return true;
  }

  const spans = parseSpans(body.spans);
  if (spans === null) {
    sendError(res, 'spans must be an array of VoiceTraceSpan records', 400);
    return true;
  }

  const requiredStages = Array.isArray(body.requiredStages)
    ? body.requiredStages.filter(
        (s): s is VoiceTraceStage => typeof s === 'string' && VALID_STAGES.has(s as VoiceTraceStage)
      )
    : undefined;

  const input: VoiceTraceCorrelationInput = {
    traceparent: body.traceparent,
    spans,
    glassToGlassBudgetMs: body.glassToGlassBudgetMs,
    requiredStages,
  };

  sendJSON(res, { report: correlateVoiceTrace(input) });
  return true;
}
