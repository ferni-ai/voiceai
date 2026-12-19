/**
 * Horizon-Zero H5 API Route (mounted synchronously in `music.ts`):
 * - POST /api/music/horizon0/dyadic-silence
 *
 * Authenticated via `requireAuth`, bounded via `parseJsonBodySafe`, and
 * flag-gated behind `HORIZON0_DYADIC_SILENCE` (default `off`).
 * @module servers/api/routes/horizon0-dyadic-silence
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { requireAuth } from '../../../api/auth-middleware.js';
import { flagOn } from '../../../config/env-flag.js';
import {
  evaluateDyadicSilence,
  type DyadicSilenceInput,
} from '../../../services/horizon-zero/dyadic-silence-engine.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';

const PATHNAME = '/api/music/horizon0/dyadic-silence';
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isPitchArr = (v: unknown): v is number[] =>
  Array.isArray(v) &&
  v.length >= 3 &&
  v.length <= 20 &&
  v.every((x): x is number => isNum(x) && x >= 60 && x <= 400);

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function parseInput(body: Record<string, unknown>): DyadicSilenceInput | null {
  if (
    !isPitchArr(body.callerPitchSeriesHz) ||
    !isPitchArr(body.companionPitchSeriesHz) ||
    !isNum(body.callerSpeechRateWpm) ||
    body.callerSpeechRateWpm < 40 ||
    body.callerSpeechRateWpm > 280 ||
    !isNum(body.companionSpeechRateWpm) ||
    body.companionSpeechRateWpm < 40 ||
    body.companionSpeechRateWpm > 280 ||
    !isNum(body.currentSilenceMs) ||
    body.currentSilenceMs < 0 ||
    body.currentSilenceMs > 15000 ||
    !isNum(body.prePauseSpeechRateDropRatio) ||
    body.prePauseSpeechRateDropRatio < 0.2 ||
    body.prePauseSpeechRateDropRatio > 1.5 ||
    !isNum(body.risingThoughtInflection01) ||
    body.risingThoughtInflection01 < 0 ||
    body.risingThoughtInflection01 > 1 ||
    !isNum(body.recentSelfCorrectionCount) ||
    !Number.isInteger(body.recentSelfCorrectionCount) ||
    body.recentSelfCorrectionCount < 0 ||
    body.recentSelfCorrectionCount > 10 ||
    typeof body.callerQuestionAsked !== 'boolean'
  ) {
    return null;
  }
  return {
    callerPitchSeriesHz: body.callerPitchSeriesHz,
    companionPitchSeriesHz: body.companionPitchSeriesHz,
    callerSpeechRateWpm: body.callerSpeechRateWpm,
    companionSpeechRateWpm: body.companionSpeechRateWpm,
    currentSilenceMs: body.currentSilenceMs,
    prePauseSpeechRateDropRatio: body.prePauseSpeechRateDropRatio,
    risingThoughtInflection01: body.risingThoughtInflection01,
    recentSelfCorrectionCount: body.recentSelfCorrectionCount,
    callerQuestionAsked: body.callerQuestionAsked,
  };
}

export async function handleHorizon0DyadicSilenceRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== PATHNAME) return false;
  if (!flagOn('HORIZON0_DYADIC_SILENCE')) return false;

  const auth = await requireAuth(req, res);
  if (!auth) return true;
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return true;
  }

  const parsed = await parseJsonBodySafe<unknown>(req, res);
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    if (!res.headersSent) sendJson(res, 400, { error: 'Invalid JSON body' });
    return true;
  }

  const input = parseInput(parsed as Record<string, unknown>);
  if (!input) {
    sendJson(res, 400, { error: 'Invalid dyadic silence payload' });
    return true;
  }

  sendJson(res, 200, { success: true, report: evaluateDyadicSilence(input) });
  return true;
}
