/**
 * Beyond-Frontier 2027 MRT Propensity & WCLS Causal Excursion Route:
 * - POST /wearables/causal-mrt — assigns bounded MRT decision points and/or
 *   estimates de-confounded WCLS proximal causal excursion effects.
 *
 * Mounted inside `handleWearablesRoutes`, authenticated via `getVerifiedUserId`,
 * bounded via `parseJsonBodySafe` (`!res.headersSent` -> 400), and flag-gated
 * behind `FRONTIER_MRT_WCLS`.
 *
 * @module servers/api/routes/frontier-mrt
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { flagOn } from '../../../config/env-flag.js';
import {
  assignMrtDecisionPoint,
  estimateWclsExcursionEffect,
  type MrtDecisionInput,
  type MrtDecisionRecord,
} from '../../../services/causal-mrt/index.js';
import {
  evaluateSequentialExperiment,
  type ExperimentArmStats,
  type ExperimentGuardrailMetrics,
  type SequentialExperimentInput,
} from '../../../services/experiments/sequential-guardrails.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';
import { getVerifiedUserId } from '../request-identity.js';

const MAX_RECORDS = 500;

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function parseDecisionInput(raw: unknown, userId: string): MrtDecisionInput | null {
  if (!isPlainObject(raw)) return null;
  if (
    typeof raw.decisionPointId !== 'string' ||
    raw.decisionPointId.trim().length === 0 ||
    raw.decisionPointId.length > 64 ||
    typeof raw.available !== 'boolean' ||
    typeof raw.inQuietHours !== 'boolean' ||
    !isFiniteNum(raw.nudgesToday) ||
    !isFiniteNum(raw.dailyBurdenCap) ||
    !isFiniteNum(raw.targetPropensity)
  ) {
    return null;
  }
  if (raw.seed !== undefined && (typeof raw.seed !== 'string' || raw.seed.length > 64)) {
    return null;
  }
  return {
    userId,
    decisionPointId: raw.decisionPointId,
    available: raw.available,
    inQuietHours: raw.inQuietHours,
    nudgesToday: raw.nudgesToday,
    dailyBurdenCap: raw.dailyBurdenCap,
    targetPropensity: raw.targetPropensity,
    seed: raw.seed,
  };
}

function parseRecords(raw: unknown): MrtDecisionRecord[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_RECORDS) return null;
  const out: MrtDecisionRecord[] = [];
  for (const item of raw) {
    if (!isPlainObject(item)) return null;
    if (
      typeof item.available !== 'boolean' ||
      (item.action !== 0 && item.action !== 1) ||
      !isFiniteNum(item.propensity) ||
      !isFiniteNum(item.stateScore) ||
      !isFiniteNum(item.outcome)
    ) {
      return null;
    }
    out.push({
      available: item.available,
      action: item.action,
      propensity: item.propensity,
      stateScore: item.stateScore,
      outcome: item.outcome,
    });
  }
  return out;
}

function parseArmStats(raw: unknown): ExperimentArmStats | null {
  if (!isPlainObject(raw)) return null;
  if (!isFiniteNum(raw.samples) || !isFiniteNum(raw.mean) || !isFiniteNum(raw.variance)) {
    return null;
  }
  return { samples: raw.samples, mean: raw.mean, variance: raw.variance };
}

function parseSequentialInput(raw: unknown): SequentialExperimentInput | null {
  if (!isPlainObject(raw)) return null;
  if (
    typeof raw.experimentId !== 'string' ||
    !raw.experimentId.trim() ||
    raw.experimentId.length > 64
  ) {
    return null;
  }
  const control = parseArmStats(raw.control);
  const treatment = parseArmStats(raw.treatment);
  if (!control || !treatment) return null;
  let guardrails: ExperimentGuardrailMetrics | undefined;
  if (raw.guardrails !== undefined) {
    if (!isPlainObject(raw.guardrails)) return null;
    guardrails = {
      ...(isFiniteNum(raw.guardrails.audioMos) ? { audioMos: raw.guardrails.audioMos } : {}),
      ...(isFiniteNum(raw.guardrails.g2gP95Ms) ? { g2gP95Ms: raw.guardrails.g2gP95Ms } : {}),
      ...(isFiniteNum(raw.guardrails.errorRate) ? { errorRate: raw.guardrails.errorRate } : {}),
      ...(isFiniteNum(raw.guardrails.unsafeSpeculationRate)
        ? { unsafeSpeculationRate: raw.guardrails.unsafeSpeculationRate }
        : {}),
    };
  }
  return {
    experimentId: raw.experimentId,
    control,
    treatment,
    ...(guardrails ? { guardrails } : {}),
  };
}

export async function handleFrontierMrtRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== '/wearables/causal-mrt') return false;
  if (!flagOn('FRONTIER_MRT_WCLS')) return false;

  const userId = getVerifiedUserId(req);
  if (!userId) {
    sendJson(res, 401, { error: 'Sign in required' });
    return true;
  }

  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return true;
  }

  const parsed = await parseJsonBodySafe<unknown>(req, res);
  if (parsed === null || !isPlainObject(parsed)) {
    if (!res.headersSent) sendJson(res, 400, { error: 'Invalid JSON body' });
    return true;
  }

  const hasDecision = parsed.decision !== undefined;
  const hasRecords = parsed.records !== undefined;
  const hasSequential = parsed.sequential !== undefined;
  if (!hasDecision && !hasRecords && !hasSequential) {
    sendJson(res, 400, { error: 'Provide decision, records, and/or sequential payload' });
    return true;
  }

  const assignment = hasDecision ? parseDecisionInput(parsed.decision, userId) : undefined;
  if (hasDecision && !assignment) {
    sendJson(res, 400, { error: 'Invalid MRT decision payload' });
    return true;
  }

  const records = hasRecords ? parseRecords(parsed.records) : undefined;
  if (hasRecords && !records) {
    sendJson(res, 400, { error: 'Invalid MRT records payload' });
    return true;
  }

  const sequentialInput = hasSequential ? parseSequentialInput(parsed.sequential) : undefined;
  if (hasSequential && !sequentialInput) {
    sendJson(res, 400, { error: 'Invalid sequential experiment payload' });
    return true;
  }

  sendJson(res, 200, {
    success: true,
    ...(assignment ? { assignment: assignMrtDecisionPoint(assignment) } : {}),
    ...(records ? { wcls: estimateWclsExcursionEffect(records) } : {}),
    ...(sequentialInput ? { sequential: evaluateSequentialExperiment(sequentialInput) } : {}),
  });
  return true;
}
