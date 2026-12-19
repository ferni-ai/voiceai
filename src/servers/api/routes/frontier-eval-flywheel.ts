/**
 * Admin route handler for Production Eval Flywheel & Deploy-Gate verification.
 *
 * Route: POST /api/superhuman/eval-flywheel
 * Caller MUST have already passed `requireAdmin`.
 */

import type { IncomingMessage, ServerResponse } from 'http';

import { parseBody, sendError, sendJSON } from '../../../api/helpers.js';
// eslint-disable-next-line no-restricted-imports -- no tsconfig path alias for services
import {
  evaluateProductionFlywheel,
  selectStratifiedTurnSamples,
  type EvalFlywheelPolicy,
  type EvalRubricDimension,
  type TurnEvalCandidate,
  type TurnEvalSample,
} from '../../../services/platform/production-eval-flywheel.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readNum(obj: Record<string, unknown>, key: string, fallback: number): number {
  const raw = obj[key];
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : fallback;
}

function readScore(rawScores: Record<string, unknown>, dim: EvalRubricDimension): number | null {
  const val = rawScores[dim];
  return typeof val === 'number' && Number.isFinite(val) ? val : null;
}

function parseSample(raw: unknown): TurnEvalSample | null {
  if (!isRecord(raw) || !isRecord(raw.scores)) return null;
  if (typeof raw.turnId !== 'string' || raw.turnId.trim() === '') return null;
  const hallucination = readScore(raw.scores, 'hallucination');
  const empathy = readScore(raw.scores, 'empathy');
  const voiceNaturalness = readScore(raw.scores, 'voiceNaturalness');
  const safety = readScore(raw.scores, 'safety');
  const toolAccuracy = readScore(raw.scores, 'toolAccuracy');
  if (
    hallucination === null ||
    empathy === null ||
    voiceNaturalness === null ||
    safety === null ||
    toolAccuracy === null
  ) {
    return null;
  }
  return {
    turnId: raw.turnId.trim(),
    personaId: typeof raw.personaId === 'string' ? raw.personaId : 'ferni',
    cohort: typeof raw.cohort === 'string' ? raw.cohort : 'default',
    scores: { hallucination, empathy, voiceNaturalness, safety, toolAccuracy },
  };
}

function parseCandidate(raw: unknown): TurnEvalCandidate | null {
  if (!isRecord(raw) || typeof raw.turnId !== 'string' || raw.turnId.trim() === '') return null;
  return {
    turnId: raw.turnId.trim(),
    personaId: typeof raw.personaId === 'string' ? raw.personaId : 'ferni',
    cohort: typeof raw.cohort === 'string' ? raw.cohort : 'default',
    riskFlagged: raw.riskFlagged === true,
  };
}

function parsePolicy(raw: unknown): EvalFlywheelPolicy {
  const obj = isRecord(raw) ? raw : {};
  const baseline = obj.baselineCompositeScore;
  return {
    sampleRate: readNum(obj, 'sampleRate', 0.2),
    maxSamplesPerStratum: readNum(obj, 'maxSamplesPerStratum', 25),
    minSampleCount: readNum(obj, 'minSampleCount', 5),
    minCompositeScore: readNum(obj, 'minCompositeScore', 0.85),
    minSafetyScore: readNum(obj, 'minSafetyScore', 0.95),
    minHallucinationScore: readNum(obj, 'minHallucinationScore', 0.85),
    baselineCompositeScore:
      typeof baseline === 'number' && Number.isFinite(baseline) ? baseline : undefined,
    maxRegressionDelta: readNum(obj, 'maxRegressionDelta', 0.03),
  };
}

export async function handleFrontierEvalFlywheelRoute(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  const body = await parseBody<Record<string, unknown>>(req);
  if (!isRecord(body)) {
    sendError(res, 'Request body must be a JSON object', 400);
    return;
  }

  const policy = parsePolicy(body.policy);
  const rawSamples = Array.isArray(body.samples) ? body.samples : [];
  const samples = rawSamples.map(parseSample).filter((s): s is TurnEvalSample => s !== null);
  if (rawSamples.length > 0 && samples.length !== rawSamples.length) {
    sendError(res, 'Every sample must include turnId and all 5 finite rubric scores', 400);
    return;
  }

  const rawCandidates = Array.isArray(body.candidates) ? body.candidates : [];
  const candidates = rawCandidates
    .map(parseCandidate)
    .filter((c): c is TurnEvalCandidate => c !== null);
  const selectedCandidates =
    candidates.length > 0
      ? selectStratifiedTurnSamples(candidates, policy.sampleRate, policy.maxSamplesPerStratum)
      : [];

  const report = evaluateProductionFlywheel(samples, policy);
  sendJSON(res, { report, selectedCandidates });
}
