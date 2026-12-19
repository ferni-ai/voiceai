/**
 * Admin route handler for Online Experimentation & Sequential Guardrail Evaluation.
 *
 * Route: POST /api/cameo/experiment-evaluate
 * Caller MUST have already passed `requireAdmin`.
 */

import type { IncomingMessage, ServerResponse } from 'http';

import { parseBody, sendError, sendJSON } from '../../../api/helpers.js';
// eslint-disable-next-line no-restricted-imports -- no tsconfig path alias for services
import {
  assignExperimentBucket,
  evaluateSequentialExperiment,
  type ArmMetricSnapshot,
  type ExperimentVariantSpec,
  type GuardrailThreshold,
  type SequentialExperimentPolicy,
} from '../../../services/platform/sequential-experiment-engine.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readNum(obj: Record<string, unknown>, key: string, fallback: number): number {
  const raw = obj[key];
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : fallback;
}

function parseArm(raw: unknown): ArmMetricSnapshot | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.samples !== 'number' || typeof raw.successes !== 'number') return null;
  const guardrails: Record<string, number> = {};
  if (isRecord(raw.guardrails)) {
    for (const [k, v] of Object.entries(raw.guardrails)) {
      if (typeof v === 'number' && Number.isFinite(v)) guardrails[k] = v;
    }
  }
  return { samples: Math.max(0, raw.samples), successes: Math.max(0, raw.successes), guardrails };
}

function parseGuardrail(raw: unknown): GuardrailThreshold | null {
  if (!isRecord(raw) || typeof raw.metric !== 'string' || raw.metric.trim() === '') return null;
  if (raw.direction !== 'max_increase' && raw.direction !== 'max_decrease') return null;
  if (typeof raw.maxDelta !== 'number' || !Number.isFinite(raw.maxDelta)) return null;
  return { metric: raw.metric.trim(), direction: raw.direction, maxDelta: raw.maxDelta };
}

function parseVariant(raw: unknown): ExperimentVariantSpec | null {
  if (!isRecord(raw) || typeof raw.name !== 'string' || raw.name.trim() === '') return null;
  if (typeof raw.weight !== 'number' || !Number.isFinite(raw.weight)) return null;
  return { name: raw.name.trim(), weight: raw.weight };
}

function parsePolicy(raw: unknown): SequentialExperimentPolicy {
  const obj = isRecord(raw) ? raw : {};
  const rawGuardrails = Array.isArray(obj.guardrails) ? obj.guardrails : [];
  const guardrails = rawGuardrails
    .map(parseGuardrail)
    .filter((g): g is GuardrailThreshold => g !== null);
  return {
    alpha: readNum(obj, 'alpha', 0.05),
    minSamplesPerArm: readNum(obj, 'minSamplesPerArm', 100),
    priorVarianceTauSq: readNum(obj, 'priorVarianceTauSq', 0.01),
    guardrails,
  };
}

export async function handleFrontierSequentialExperimentRoute(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  const body = await parseBody<Record<string, unknown>>(req);
  if (!isRecord(body)) {
    sendError(res, 'Request body must be a JSON object', 400);
    return;
  }

  const control = parseArm(body.control);
  const treatment = parseArm(body.treatment);
  if (control === null || treatment === null) {
    sendError(res, 'Request body must include valid control and treatment metric snapshots', 400);
    return;
  }

  const report = evaluateSequentialExperiment(control, treatment, parsePolicy(body.policy));

  let assignedBucket: string | null = null;
  if (
    typeof body.experimentId === 'string' &&
    typeof body.subjectId === 'string' &&
    Array.isArray(body.variants)
  ) {
    const variants = body.variants
      .map(parseVariant)
      .filter((v): v is ExperimentVariantSpec => v !== null);
    assignedBucket = assignExperimentBucket(body.experimentId, body.subjectId, variants);
  }

  sendJSON(res, { report, assignedBucket });
}
