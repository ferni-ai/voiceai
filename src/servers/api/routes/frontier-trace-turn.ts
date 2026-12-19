/**
 * Frontier OpenTelemetry Voice-Turn Trace Propagator Route:
 * - POST /api/agents/cognitive-loop/trace-turn — parses/propagates W3C
 *   `traceparent`, scores 7-stage voice turn latency against per-stage SLO
 *   budgets, and returns zero-PII OTel span attributes.
 *
 * Mounted inside `handleFrontierLoopRoutes` behind `FRONTIER_COGNITIVE_LOOP`
 * and verified `requireAuth`.
 *
 * @module servers/api/routes/frontier-trace-turn
 */

import type { IncomingMessage, ServerResponse } from 'http';
import {
  analyzeVoiceTurnTrace,
  formatTraceparent,
  parseTraceparent,
  type VoiceStageSpanInput,
  type VoiceTraceStage,
} from '../../../services/telemetry/voice-turn-trace-propagator.js';

const VALID_STAGES: ReadonlySet<string> = new Set<VoiceTraceStage>([
  'webrtc_ingress',
  'cloud_run_api',
  'livekit_worker',
  'stt_final',
  'llm_ttft',
  'tool_dispatch',
  'tts_first_audio',
]);

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function parseStageSpan(v: unknown): VoiceStageSpanInput | null {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const obj = v as Record<string, unknown>;
  if (
    typeof obj.stage !== 'string' ||
    !VALID_STAGES.has(obj.stage) ||
    typeof obj.durationMs !== 'number' ||
    !Number.isFinite(obj.durationMs) ||
    (obj.status !== 'ok' && obj.status !== 'error')
  ) {
    return null;
  }
  return {
    stage: obj.stage as VoiceTraceStage,
    durationMs: obj.durationMs,
    status: obj.status,
    ...(typeof obj.spanId === 'string' ? { spanId: obj.spanId } : {}),
  };
}

export function handleFrontierTraceTurn(
  req: IncomingMessage,
  res: ServerResponse,
  body: Record<string, unknown>
): true {
  const turnId =
    typeof body.turnId === 'string' && body.turnId.trim().length > 0
      ? body.turnId.trim().slice(0, 64)
      : '';
  if (!turnId || !Array.isArray(body.spans)) {
    sendJson(res, 400, { error: 'turnId and spans array are required' });
    return true;
  }

  const spans: VoiceStageSpanInput[] = [];
  for (const item of body.spans.slice(0, 32)) {
    const parsed = parseStageSpan(item);
    if (!parsed) {
      sendJson(res, 400, { error: 'Invalid voice stage span entry' });
      return true;
    }
    spans.push(parsed);
  }

  const headerTp =
    typeof req.headers.traceparent === 'string' ? req.headers.traceparent : undefined;
  const rawTp = typeof body.traceparent === 'string' ? body.traceparent : headerTp;
  const parsedIncoming = parseTraceparent(rawTp);
  const analysis = analyzeVoiceTurnTrace(turnId, rawTp, spans);

  sendJson(res, 200, {
    success: true,
    incomingTraceparentValid: parsedIncoming !== null,
    normalizedIncomingTraceparent: parsedIncoming ? formatTraceparent(parsedIncoming) : null,
    analysis,
  });
  return true;
}
