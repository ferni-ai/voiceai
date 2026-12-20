/**
 * Frontier Sequential Experimentation & Guardrail Gate Route:
 * - POST /api/v1/admin/experiments/sequential-gate
 *
 * Mounted inside `handleAdminExperimentsRoutes` (already admin-authenticated by
 * `src/api/v1/admin/index.ts`). Uses bounded `parseJsonBodySafe` (413/400).
 *
 * @module api/frontier-sequential-experiment
 */

import type { IncomingMessage, ServerResponse } from 'http';
import {
  evaluateSequentialExperimentGate,
  type ArmSummary,
  type GuardrailMetricInput,
  type SequentialExperimentInput,
} from '../observability/sequential-experiment-gate.js';
import { parseJsonBodySafe } from '../utils/ddos-protection.js';

const ROUTE_PATH = '/api/v1/admin/experiments/sequential-gate';
const MAX_GUARDRAILS = 25;

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function parseArm(raw: unknown): ArmSummary | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  if (
    typeof rec.samples !== 'number' ||
    !Number.isInteger(rec.samples) ||
    rec.samples <= 0 ||
    !isFiniteNum(rec.mean) ||
    !isFiniteNum(rec.variance) ||
    rec.variance < 0
  ) {
    return null;
  }
  return { samples: rec.samples, mean: rec.mean, variance: rec.variance };
}

function parseSingleGuardrail(item: unknown): GuardrailMetricInput | null {
  if (typeof item !== 'object' || item === null || Array.isArray(item)) return null;
  const rec = item as Record<string, unknown>;
  if (
    typeof rec.name !== 'string' ||
    rec.name.trim().length === 0 ||
    !isFiniteNum(rec.controlValue) ||
    !isFiniteNum(rec.treatmentValue) ||
    !isFiniteNum(rec.maxAllowedDelta)
  ) {
    return null;
  }
  const hardCeiling = isFiniteNum(rec.hardCeiling) ? rec.hardCeiling : undefined;
  return {
    name: rec.name.trim(),
    controlValue: rec.controlValue,
    treatmentValue: rec.treatmentValue,
    maxAllowedDelta: rec.maxAllowedDelta,
    ...(hardCeiling !== undefined ? { hardCeiling } : {}),
  };
}

function parseGuardrails(raw: unknown): GuardrailMetricInput[] | null {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > MAX_GUARDRAILS) return null;
  const out: GuardrailMetricInput[] = [];
  for (const item of raw) {
    const parsed = parseSingleGuardrail(item);
    if (parsed === null) return null;
    out.push(parsed);
  }
  return out;
}

function parseOptionalParams(body: Record<string, unknown>): Partial<SequentialExperimentInput> {
  const opts: Partial<SequentialExperimentInput> = {};
  if (isFiniteNum(body.alpha)) opts.alpha = body.alpha;
  if (isFiniteNum(body.mixingVariance)) opts.mixingVariance = body.mixingVariance;
  if (typeof body.minSamplesPerArm === 'number' && Number.isInteger(body.minSamplesPerArm)) {
    opts.minSamplesPerArm = body.minSamplesPerArm;
  }
  if (typeof body.maxSamplesPerArm === 'number' && Number.isInteger(body.maxSamplesPerArm)) {
    opts.maxSamplesPerArm = body.maxSamplesPerArm;
  }
  if (isFiniteNum(body.minDetectableLift)) opts.minDetectableLift = body.minDetectableLift;
  return opts;
}

export async function handleFrontierSeqExpRoute(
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
  const control = parseArm(body.control);
  const treatment = parseArm(body.treatment);
  const guardrails = parseGuardrails(body.guardrails);
  const experimentId = typeof body.experimentId === 'string' ? body.experimentId.trim() : '';

  if (experimentId.length === 0 || control === null || treatment === null || guardrails === null) {
    sendJson(res, 400, {
      error:
        'Expected experimentId, control/treatment { samples, mean, variance }, and optional guardrails[]',
    });
    return true;
  }

  const result = evaluateSequentialExperimentGate({
    experimentId,
    control,
    treatment,
    guardrails,
    ...parseOptionalParams(body),
  });

  sendJson(res, 200, { success: true, result });
  return true;
}
