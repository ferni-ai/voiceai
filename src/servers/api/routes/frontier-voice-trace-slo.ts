/**
 * HTTP endpoint for the End-to-End Voice Turn Trace Context & SLO Attribution Engine.
 *
 * Route: POST /api/frontier/voice-trace-slo
 *
 * @module servers/api/routes/frontier-voice-trace-slo
 */

import type { IncomingMessage, ServerResponse } from 'node:http';
import { requireAdmin } from '../../../api/auth-middleware.js';
import { parseBodySafe } from '../../../utils/ddos-protection.js';
// eslint-disable-next-line no-restricted-imports -- L5 route mounts pure voice trace SLO attributor directly
import {
  attributeVoiceTurnTraceSlo,
  DEFAULT_VOICE_TURN_SLO_BUDGET,
  type VoiceTurnSloBudget,
  type VoiceTurnStageLatencies,
  type VoiceTurnTraceInput,
} from '../../../services/platform/voice-trace-slo-attributor.js';

const VOICE_TRACE_SLO_PATH = '/api/frontier/voice-trace-slo';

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

function parseLatencies(raw: unknown): VoiceTurnStageLatencies | null {
  if (!isRecord(raw)) return null;
  const webrtcIngressMs = readNumber(raw, 'webrtcIngressMs');
  const sttFinalizationMs = readNumber(raw, 'sttFinalizationMs');
  const promptAndCacheMs = readNumber(raw, 'promptAndCacheMs');
  const llmTtftMs = readNumber(raw, 'llmTtftMs');
  const toolExecutionMs = readNumber(raw, 'toolExecutionMs');
  const ttsTtfbMs = readNumber(raw, 'ttsTtfbMs');
  if (
    webrtcIngressMs === null ||
    sttFinalizationMs === null ||
    promptAndCacheMs === null ||
    llmTtftMs === null ||
    toolExecutionMs === null ||
    ttsTtfbMs === null
  ) {
    return null;
  }
  return {
    webrtcIngressMs,
    sttFinalizationMs,
    promptAndCacheMs,
    llmTtftMs,
    toolExecutionMs,
    ttsTtfbMs,
  };
}

function parseBudget(raw: unknown): VoiceTurnSloBudget {
  if (!isRecord(raw)) return DEFAULT_VOICE_TURN_SLO_BUDGET;
  return {
    targetGlassToGlassMs:
      readNumber(raw, 'targetGlassToGlassMs') ?? DEFAULT_VOICE_TURN_SLO_BUDGET.targetGlassToGlassMs,
    warningRatio: readNumber(raw, 'warningRatio') ?? DEFAULT_VOICE_TURN_SLO_BUDGET.warningRatio,
    stageBudgetsMs: DEFAULT_VOICE_TURN_SLO_BUDGET.stageBudgetsMs,
  };
}

function parseTraceInput(
  req: IncomingMessage,
  body: Record<string, unknown>
): VoiceTurnTraceInput | null {
  const callId = typeof body.callId === 'string' && body.callId.trim() ? body.callId.trim() : null;
  const turnIndex = readNumber(body, 'turnIndex');
  const latencies = parseLatencies(body.latencies);
  if (callId === null || turnIndex === null || !latencies) return null;

  const headerTrace = req.headers.traceparent;
  const incomingTraceparent =
    typeof body.incomingTraceparent === 'string'
      ? body.incomingTraceparent
      : typeof headerTrace === 'string'
        ? headerTrace
        : null;

  return {
    callId,
    turnIndex,
    incomingTraceparent,
    latencies,
    promptCacheHitRatio: readNumber(body, 'promptCacheHitRatio') ?? 0,
  };
}

export async function handleFrontierVoiceTraceSloRoute(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== VOICE_TRACE_SLO_PATH) return false;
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

  const input = parseTraceInput(req, body);
  if (!input) {
    sendJson(res, 400, { error: 'Missing required callId, turnIndex, or latencies fields' });
    return true;
  }

  const report = attributeVoiceTurnTraceSlo(input, parseBudget(body.budget));
  sendJson(res, 200, { report });
  return true;
}
