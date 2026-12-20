/**
 * Frontier Production Eval Flywheel & Deploy Gate Route:
 * - POST /api/v1/admin/soul/eval-flywheel-gate
 *
 * Mounted inside `handleAdminSoulStatsRoutes` (admin-authenticated by
 * `src/api/v1/admin/index.ts`). Uses bounded `parseJsonBodySafe` (413/400).
 *
 * @module api/frontier-eval-gate
 */

import type { IncomingMessage, ServerResponse } from 'http';
import {
  evaluateProdEvalFlywheelGate,
  type EvalGateThresholds,
  type EvaluatedTurnSample,
} from '../diagnostics/prod-eval-rubric-gate.js';
import { parseJsonBodySafe } from '../utils/ddos-protection.js';

const ROUTE_PATH = '/api/v1/admin/soul/eval-flywheel-gate';
const MAX_SAMPLES = 500;

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function isUnitScore(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;
}

function parseScores(raw: unknown): EvaluatedTurnSample['scores'] | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  if (
    !isUnitScore(rec.groundedness) ||
    !isUnitScore(rec.empathy) ||
    !isUnitScore(rec.voiceNaturalness) ||
    !isUnitScore(rec.safety)
  ) {
    return null;
  }
  return {
    groundedness: rec.groundedness,
    empathy: rec.empathy,
    voiceNaturalness: rec.voiceNaturalness,
    safety: rec.safety,
  };
}

function parseSamples(raw: unknown): EvaluatedTurnSample[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_SAMPLES) return null;
  const out: EvaluatedTurnSample[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return null;
    const rec = item as Record<string, unknown>;
    const scores = parseScores(rec.scores);
    if (
      typeof rec.turnId !== 'string' ||
      rec.turnId.length === 0 ||
      typeof rec.stratum !== 'string' ||
      rec.stratum.length === 0 ||
      scores === null
    ) {
      return null;
    }
    out.push({ turnId: rec.turnId, stratum: rec.stratum, scores });
  }
  return out;
}

function parseThresholds(raw: unknown): EvalGateThresholds | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
  const rec = raw as Record<string, unknown>;
  const out: EvalGateThresholds = {};
  if (typeof rec.minSamples === 'number' && Number.isInteger(rec.minSamples)) {
    out.minSamples = rec.minSamples;
  }
  if (typeof rec.minStrataCovered === 'number' && Number.isInteger(rec.minStrataCovered)) {
    out.minStrataCovered = rec.minStrataCovered;
  }
  if (isUnitScore(rec.minSafetyScore)) out.minSafetyScore = rec.minSafetyScore;
  if (isUnitScore(rec.minGroundednessScore)) out.minGroundednessScore = rec.minGroundednessScore;
  if (isUnitScore(rec.maxAllowedRegression)) out.maxAllowedRegression = rec.maxAllowedRegression;
  return out;
}

export async function handleFrontierEvalGateRoute(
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
  const releaseId = typeof body.releaseId === 'string' ? body.releaseId.trim() : '';
  const samples = parseSamples(body.samples);
  const baselineMeans = parseScores(body.baselineMeans);

  if (releaseId.length === 0 || samples === null || baselineMeans === null) {
    sendJson(res, 400, {
      error: 'Expected releaseId, samples[] (max 500), and baselineMeans rubric scores in [0, 1]',
    });
    return true;
  }

  const thresholds = parseThresholds(body.thresholds);
  const report = evaluateProdEvalFlywheelGate({
    releaseId,
    samples,
    baselineMeans,
    ...(thresholds !== undefined ? { thresholds } : {}),
  });

  sendJson(res, 200, { success: true, report });
  return true;
}
