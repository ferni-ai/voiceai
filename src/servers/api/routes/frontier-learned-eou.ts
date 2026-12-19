/**
 * Frontier Learned EOU & Full-Duplex Turn-Taking Route:
 * - POST /api/voice-presence/eou-score
 *
 * Mounted inside `handleVoicePresenceRoutes` AFTER CORS, rate limiting, and
 * verified admin auth (`requireAdmin`).
 */

import type { IncomingMessage, ServerResponse } from 'http';
// eslint-disable-next-line no-restricted-imports -- L5 route mounts pure learned EOU scorer directly
import {
  scoreLearnedEouTurn,
  type EouTurnSignals,
} from '../../../services/platform/learned-eou-scorer.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function parseSignals(body: Record<string, unknown>): EouTurnSignals | null {
  if (
    !isFiniteNum(body.silenceMs) ||
    !isFiniteNum(body.pitchSlopeSemitonesPerSec) ||
    !isFiniteNum(body.energyDropDb) ||
    !isFiniteNum(body.semanticCompleteness) ||
    typeof body.endsWithFiller !== 'boolean'
  ) {
    return null;
  }
  return {
    silenceMs: body.silenceMs,
    pitchSlopeSemitonesPerSec: body.pitchSlopeSemitonesPerSec,
    energyDropDb: body.energyDropDb,
    semanticCompleteness: body.semanticCompleteness,
    endsWithFiller: body.endsWithFiller,
    userSpeakingRateWpm: isFiniteNum(body.userSpeakingRateWpm)
      ? body.userSpeakingRateWpm
      : undefined,
    agentCurrentlySpeaking:
      typeof body.agentCurrentlySpeaking === 'boolean' ? body.agentCurrentlySpeaking : undefined,
    overlapMs: isFiniteNum(body.overlapMs) ? body.overlapMs : undefined,
    targetGlassToGlassMs: isFiniteNum(body.targetGlassToGlassMs)
      ? body.targetGlassToGlassMs
      : undefined,
  };
}

export async function handleLearnedEouScoreRoute(
  req: IncomingMessage,
  res: ServerResponse
): Promise<boolean> {
  const parsed = await parseJsonBodySafe<unknown>(req, res);
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    if (!res.headersSent) sendJson(res, 400, { error: 'Invalid JSON body' });
    return true;
  }
  const signals = parseSignals(parsed as Record<string, unknown>);
  if (!signals) {
    sendJson(res, 400, { error: 'Invalid EOU turn signals payload' });
    return true;
  }
  sendJson(res, 200, { success: true, decision: scoreLearnedEouTurn(signals) });
  return true;
}
