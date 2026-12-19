/**
 * HTTP endpoint for the Production Eval Flywheel & Rubric Deploy-Gate Evaluator.
 *
 * Route: POST /api/v1/frontier/eval-deploy-gate
 *
 * @module servers/api/routes/frontier-eval-deploy-gate
 */

import type { IncomingMessage, ServerResponse } from 'node:http';
import { requireAdmin } from '../../../api/auth-middleware.js';
import { parseBodySafe } from '../../../utils/ddos-protection.js';
// eslint-disable-next-line no-restricted-imports -- L5 route mounts pure eval deploy-gate engine directly
import {
  DEFAULT_EVAL_RUBRIC_BASELINES,
  evaluateRubricDeployGate,
  type EvalRubricBaselines,
  type TurnRubricSample,
} from '../../../services/platform/eval-rubric-deploy-gate.js';

const EVAL_DEPLOY_GATE_PATH = '/api/v1/frontier/eval-deploy-gate';

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readNum(obj: Record<string, unknown>, key: string): number | null {
  const val = obj[key];
  return typeof val === 'number' && Number.isFinite(val) ? val : null;
}

function parseSamples(raw: unknown): TurnRubricSample[] | null {
  if (!Array.isArray(raw)) return null;
  const samples: TurnRubricSample[] = [];
  for (const item of raw) {
    if (!isRecord(item)) return null;
    const turnId =
      typeof item.turnId === 'string' && item.turnId.trim() ? item.turnId.trim() : null;
    const hallucinationScore = readNum(item, 'hallucinationScore');
    const empathyScore = readNum(item, 'empathyScore');
    const voiceNaturalnessScore = readNum(item, 'voiceNaturalnessScore');
    const safetyScore = readNum(item, 'safetyScore');
    if (
      turnId === null ||
      hallucinationScore === null ||
      empathyScore === null ||
      voiceNaturalnessScore === null ||
      safetyScore === null
    ) {
      return null;
    }
    samples.push({ turnId, hallucinationScore, empathyScore, voiceNaturalnessScore, safetyScore });
  }
  return samples;
}

function parseBaselines(raw: unknown): EvalRubricBaselines {
  if (!isRecord(raw)) return DEFAULT_EVAL_RUBRIC_BASELINES;
  return {
    hallucinationBaseline:
      readNum(raw, 'hallucinationBaseline') ?? DEFAULT_EVAL_RUBRIC_BASELINES.hallucinationBaseline,
    empathyBaseline:
      readNum(raw, 'empathyBaseline') ?? DEFAULT_EVAL_RUBRIC_BASELINES.empathyBaseline,
    voiceNaturalnessBaseline:
      readNum(raw, 'voiceNaturalnessBaseline') ??
      DEFAULT_EVAL_RUBRIC_BASELINES.voiceNaturalnessBaseline,
    safetyFloor: readNum(raw, 'safetyFloor') ?? DEFAULT_EVAL_RUBRIC_BASELINES.safetyFloor,
    maxRegressionDelta:
      readNum(raw, 'maxRegressionDelta') ?? DEFAULT_EVAL_RUBRIC_BASELINES.maxRegressionDelta,
    minSampleCount: readNum(raw, 'minSampleCount') ?? DEFAULT_EVAL_RUBRIC_BASELINES.minSampleCount,
  };
}

export async function handleFrontierEvalDeployGateRoute(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== EVAL_DEPLOY_GATE_PATH) return false;
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Use POST' });
    return true;
  }
  if (!(await requireAdmin(req, res))) return true;

  const parsed = await parseBodySafe(req, res, { maxSize: 65536 });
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

  const releaseId =
    typeof body.releaseId === 'string' && body.releaseId.trim() ? body.releaseId.trim() : null;
  const samples = parseSamples(body.samples);
  if (releaseId === null || !samples) {
    sendJson(res, 400, { error: 'Missing valid releaseId or samples array' });
    return true;
  }

  const report = evaluateRubricDeployGate(releaseId, samples, parseBaselines(body.baselines));
  sendJson(res, 200, { report });
  return true;
}
