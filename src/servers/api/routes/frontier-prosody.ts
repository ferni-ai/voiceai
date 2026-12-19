/**
 * Beyond-Frontier 2027 Acoustic-Lexical Incongruence Endpoint:
 * - POST /api/ambient-mode/prosody-affect — evaluates caller-supplied acoustic
 *   deltas via the canonical `voice-mismatch.ts` detector and returns mismatch
 *   details + prosodic pacing targets (endpoint-only; live voice-loop client
 *   wiring to follow).
 *
 * Mounted inside `handleAmbientSurfacesRoutes` AFTER Firebase user authentication.
 * Uses shared `parseJsonBodySafe` (`!res.headersSent` -> 400) and is flag-gated
 * behind `FRONTIER_PROSODY_INCONGRUENCE`.
 *
 * @module servers/api/routes/frontier-prosody
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { flagOn } from '../../../config/env-flag.js';
import {
  analyzeProsodyIncongruence,
  type ProsodyAffectInput,
} from '../../../services/prosody-affect/index.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';
import { handleBeyond2030ValueDriftRoutes } from './beyond2030-value-drift.js';

const MAX_UTTERANCE_LEN = 1000;
const MAX_SIGH_COUNT = 10;

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function parseProsodyInput(body: Record<string, unknown>): ProsodyAffectInput | null {
  if (
    !isFiniteNum(body.pitchVarianceRatio) ||
    !isFiniteNum(body.speechRateRatio) ||
    !isFiniteNum(body.sighCount) ||
    !Number.isInteger(body.sighCount) ||
    body.sighCount < 0 ||
    body.sighCount > MAX_SIGH_COUNT ||
    !isFiniteNum(body.pauseLatencyRatio) ||
    !isFiniteNum(body.energyDbDelta) ||
    !isFiniteNum(body.lexicalValence)
  ) {
    return null;
  }
  if (
    body.utteranceText !== undefined &&
    (typeof body.utteranceText !== 'string' || body.utteranceText.length > MAX_UTTERANCE_LEN)
  ) {
    return null;
  }
  if (body.safetyHold !== undefined && typeof body.safetyHold !== 'boolean') {
    return null;
  }
  return {
    pitchVarianceRatio: body.pitchVarianceRatio,
    speechRateRatio: body.speechRateRatio,
    sighCount: body.sighCount,
    pauseLatencyRatio: body.pauseLatencyRatio,
    energyDbDelta: body.energyDbDelta,
    lexicalValence: body.lexicalValence,
    utteranceText: body.utteranceText,
    ...(body.safetyHold !== undefined ? { safetyHold: body.safetyHold } : {}),
  };
}

export async function handleFrontierProsodyRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname === '/api/ambient-mode/value-drift')
    return handleBeyond2030ValueDriftRoutes(req, res, pathname);
  if (pathname !== '/api/ambient-mode/prosody-affect') return false;
  if (!flagOn('FRONTIER_PROSODY_INCONGRUENCE')) return false;

  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return true;
  }

  const parsed = await parseJsonBodySafe<unknown>(req, res);
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    if (!res.headersSent) sendJson(res, 400, { error: 'Invalid JSON body' });
    return true;
  }

  const input = parseProsodyInput(parsed as Record<string, unknown>);
  if (!input) {
    sendJson(res, 400, { error: 'Invalid prosody affect payload' });
    return true;
  }

  const analysis = analyzeProsodyIncongruence(input);
  sendJson(res, 200, { success: true, analysis });
  return true;
}
