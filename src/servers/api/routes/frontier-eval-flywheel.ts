/**
 * Frontier Admin Route: Continuous Production Eval Flywheel & Auto-Rollback Gate.
 *
 * Mounted behind `requireAdmin` at `POST /api/llm-content/eval-flywheel-gate`.
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { parseBody, sendError, sendJSON } from '../../../api/helpers.js';
// eslint-disable-next-line no-restricted-imports -- no tsconfig path alias for services
import {
  evaluateProdEvalFlywheel,
  type EvalDimensionBaseline,
  type ProdEvalFlywheelInput,
  type TurnRubricSample,
} from '../../../services/platform/prod-eval-flywheel-gate.js';

interface EvalFlywheelBody {
  releaseId?: unknown;
  samples?: unknown;
  totalProductionTurns?: unknown;
  baseline?: unknown;
  minSampleCount?: number;
  minSamplingCoveragePct?: number;
  maxAllowedDrop?: number;
  safetyFloor?: number;
}

function parseBaseline(raw: unknown): EvalDimensionBaseline | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const c = raw as Record<string, unknown>;
  if (
    typeof c.groundedness !== 'number' ||
    typeof c.empathy !== 'number' ||
    typeof c.voiceNaturalness !== 'number' ||
    typeof c.safety !== 'number'
  ) {
    return null;
  }
  return {
    groundedness: c.groundedness,
    empathy: c.empathy,
    voiceNaturalness: c.voiceNaturalness,
    safety: c.safety,
  };
}

function parseSingleSample(item: unknown): TurnRubricSample | null {
  if (typeof item !== 'object' || item === null) return null;
  const c = item as Record<string, unknown>;
  if (
    typeof c.turnId !== 'string' ||
    typeof c.groundednessScore !== 'number' ||
    typeof c.empathyScore !== 'number' ||
    typeof c.voiceNaturalnessScore !== 'number' ||
    typeof c.safetyScore !== 'number'
  ) {
    return null;
  }
  return {
    turnId: c.turnId,
    groundednessScore: c.groundednessScore,
    empathyScore: c.empathyScore,
    voiceNaturalnessScore: c.voiceNaturalnessScore,
    safetyScore: c.safetyScore,
  };
}

function parseSamples(raw: unknown): TurnRubricSample[] | null {
  if (!Array.isArray(raw)) return null;
  const out: TurnRubricSample[] = [];
  for (const item of raw) {
    const parsed = parseSingleSample(item);
    if (!parsed) return null;
    out.push(parsed);
  }
  return out;
}

export async function handleFrontierEvalFlywheelRoute(
  req: IncomingMessage,
  res: ServerResponse
): Promise<boolean> {
  const body = await parseBody<EvalFlywheelBody>(req);
  if (
    body === null ||
    typeof body !== 'object' ||
    typeof body.releaseId !== 'string' ||
    typeof body.totalProductionTurns !== 'number'
  ) {
    sendError(
      res,
      'Request body must include releaseId, totalProductionTurns, baseline, and samples',
      400
    );
    return true;
  }

  const baseline = parseBaseline(body.baseline);
  const samples = parseSamples(body.samples);
  if (!baseline || !samples) {
    sendError(res, 'Invalid baseline or samples payload', 400);
    return true;
  }

  const input: ProdEvalFlywheelInput = {
    releaseId: body.releaseId,
    samples,
    totalProductionTurns: body.totalProductionTurns,
    baseline,
    minSampleCount: body.minSampleCount,
    minSamplingCoveragePct: body.minSamplingCoveragePct,
    maxAllowedDrop: body.maxAllowedDrop,
    safetyFloor: body.safetyFloor,
  };

  sendJSON(res, { report: evaluateProdEvalFlywheel(input) });
  return true;
}
