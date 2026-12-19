/**
 * HTTP endpoint for the Online Sequential Experimentation & Guardrail SPRT Evaluator.
 *
 * Route: POST /api/frontier/sequential-sprt
 *
 * @module servers/api/routes/frontier-sequential-sprt
 */

import type { IncomingMessage, ServerResponse } from 'node:http';
import { requireAdmin } from '../../../api/auth-middleware.js';
import { parseBodySafe } from '../../../utils/ddos-protection.js';
// eslint-disable-next-line no-restricted-imports -- L5 route mounts pure sequential SPRT evaluator directly
import {
  DEFAULT_EXPERIMENT_GUARDRAIL_POLICY,
  evaluateSequentialExperiment,
  type ExperimentArmStats,
  type ExperimentGuardrailPolicy,
} from '../../../services/platform/sequential-experiment-guardrail.js';

const SEQUENTIAL_SPRT_PATH = '/api/frontier/sequential-sprt';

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

function parseArm(raw: unknown): ExperimentArmStats | null {
  if (!isRecord(raw)) return null;
  const exposures = readNumber(raw, 'exposures');
  const conversions = readNumber(raw, 'conversions');
  const p95LatencyMs = readNumber(raw, 'p95LatencyMs');
  const meanUtmosScore = readNumber(raw, 'meanUtmosScore');
  const errorRate = readNumber(raw, 'errorRate');
  const safetyIncidentRate = readNumber(raw, 'safetyIncidentRate');

  if (
    exposures === null ||
    conversions === null ||
    p95LatencyMs === null ||
    meanUtmosScore === null ||
    errorRate === null ||
    safetyIncidentRate === null
  ) {
    return null;
  }
  return {
    exposures,
    conversions,
    p95LatencyMs,
    meanUtmosScore,
    errorRate,
    safetyIncidentRate,
  };
}

function parsePolicy(raw: unknown): ExperimentGuardrailPolicy {
  if (!isRecord(raw)) return DEFAULT_EXPERIMENT_GUARDRAIL_POLICY;
  return {
    alpha: readNumber(raw, 'alpha') ?? DEFAULT_EXPERIMENT_GUARDRAIL_POLICY.alpha,
    beta: readNumber(raw, 'beta') ?? DEFAULT_EXPERIMENT_GUARDRAIL_POLICY.beta,
    minExposuresPerArm:
      readNumber(raw, 'minExposuresPerArm') ??
      DEFAULT_EXPERIMENT_GUARDRAIL_POLICY.minExposuresPerArm,
    minRelativeLift:
      readNumber(raw, 'minRelativeLift') ?? DEFAULT_EXPERIMENT_GUARDRAIL_POLICY.minRelativeLift,
    maxLatencyRegressionMs:
      readNumber(raw, 'maxLatencyRegressionMs') ??
      DEFAULT_EXPERIMENT_GUARDRAIL_POLICY.maxLatencyRegressionMs,
    maxMosDrop: readNumber(raw, 'maxMosDrop') ?? DEFAULT_EXPERIMENT_GUARDRAIL_POLICY.maxMosDrop,
    maxErrorRateIncrease:
      readNumber(raw, 'maxErrorRateIncrease') ??
      DEFAULT_EXPERIMENT_GUARDRAIL_POLICY.maxErrorRateIncrease,
    maxSafetyIncidentIncrease:
      readNumber(raw, 'maxSafetyIncidentIncrease') ??
      DEFAULT_EXPERIMENT_GUARDRAIL_POLICY.maxSafetyIncidentIncrease,
  };
}

export async function handleFrontierSequentialSprtRoute(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== SEQUENTIAL_SPRT_PATH) return false;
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

  const experimentId =
    typeof body.experimentId === 'string' && body.experimentId.trim()
      ? body.experimentId.trim()
      : null;
  const control = parseArm(body.control);
  const treatment = parseArm(body.treatment);
  if (experimentId === null || !control || !treatment) {
    sendJson(res, 400, { error: 'Missing required experimentId, control, or treatment fields' });
    return true;
  }

  const result = evaluateSequentialExperiment(
    experimentId,
    control,
    treatment,
    parsePolicy(body.policy)
  );
  sendJson(res, 200, { result });
  return true;
}
