/**
 * Frontier Semantic + Acoustic EOU Turn Evaluator Route:
 * - POST /api/intelligent-routing/learned-eou-eval
 *
 * Mounted inside `handleIntelligentRoutingRoutes` AFTER `requireAdmin`.
 *
 * @module servers/api/routes/frontier-learned-eou
 */

import type { IncomingMessage, ServerResponse } from 'http';
import {
  evaluateLearnedEouTurns,
  type EouFrameInput,
} from '../../../services/platform/learned-eou-evaluator.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function parseFrame(raw: unknown): EouFrameInput | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  if (
    typeof rec.frameId !== 'string' ||
    typeof rec.transcriptSoFar !== 'string' ||
    !isFiniteNumber(rec.silenceMs) ||
    !isFiniteNumber(rec.pitchSlopeHzPerSec) ||
    !isFiniteNumber(rec.trailingEnergyDb) ||
    typeof rec.agentSpeaking !== 'boolean'
  ) {
    return null;
  }

  return {
    frameId: rec.frameId,
    transcriptSoFar: rec.transcriptSoFar,
    silenceMs: rec.silenceMs,
    pitchSlopeHzPerSec: rec.pitchSlopeHzPerSec,
    trailingEnergyDb: rec.trailingEnergyDb,
    agentSpeaking: rec.agentSpeaking,
    echoConfidence: isFiniteNumber(rec.echoConfidence) ? rec.echoConfidence : undefined,
  };
}

export async function handleFrontierLearnedEouRoute(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== '/api/intelligent-routing/learned-eou-eval') return false;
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
  if (!Array.isArray(body.frames) || body.frames.length > 500) {
    sendJson(res, 400, { error: 'frames must be an array of at most 500 entries' });
    return true;
  }

  const frames: EouFrameInput[] = [];
  for (const rawFrame of body.frames) {
    const frame = parseFrame(rawFrame);
    if (frame === null) {
      sendJson(res, 400, { error: 'Invalid frame entry in frames array' });
      return true;
    }
    frames.push(frame);
  }

  const report = evaluateLearnedEouTurns({
    sessionId: body.sessionId,
    frames,
    commitThreshold: isFiniteNumber(body.commitThreshold) ? body.commitThreshold : undefined,
    targetResponseBudgetMs: isFiniteNumber(body.targetResponseBudgetMs)
      ? body.targetResponseBudgetMs
      : undefined,
  });
  sendJson(res, 200, { success: true, report });
  return true;
}
