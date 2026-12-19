/**
 * Beyond-2030 B1 API Route (mounted in `frontier-pareto.ts`):
 * - POST /api/ambient-mode/life-pareto/hysteresis-twin
 *
 * Authenticated via `getVerifiedUserId`, bounded via `parseJsonBodySafe`,
 * and flag-gated behind `BEYOND2030_HYSTERESIS_TWIN` (default `off`).
 * @module servers/api/routes/beyond2030-hysteresis
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { flagOn } from '../../../config/env-flag.js';
import {
  simulateHysteresisTrajectoryTwin,
  type HysteresisTwinInput,
  type TrajectoryLeverScenario,
  type TwinInitialState,
} from '../../../services/beyond-2030/hysteresis-trajectory-twin.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';
import { getVerifiedUserId } from '../request-identity.js';

const TWIN_PATH = '/api/ambient-mode/life-pareto/hysteresis-twin';
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function parseInitial(raw: unknown): TwinInitialState | null {
  if (!isObj(raw)) return null;
  if (
    !isNum(raw.burnoutDebt) ||
    !isNum(raw.relationalTrust) ||
    !isNum(raw.skillCapital) ||
    !isNum(raw.runwayMonths) ||
    !isNum(raw.weeklyWorkload) ||
    !isNum(raw.weeklyRecovery)
  ) {
    return null;
  }
  return {
    burnoutDebt: raw.burnoutDebt,
    relationalTrust: raw.relationalTrust,
    skillCapital: raw.skillCapital,
    runwayMonths: raw.runwayMonths,
    weeklyWorkload: raw.weeklyWorkload,
    weeklyRecovery: raw.weeklyRecovery,
  };
}

function parseScenarios(raw: unknown): TrajectoryLeverScenario[] | null {
  if (!Array.isArray(raw) || raw.length > 6) return null;
  const out: TrajectoryLeverScenario[] = [];
  for (const s of raw) {
    if (
      !isObj(s) ||
      typeof s.id !== 'string' ||
      !s.id.trim() ||
      typeof s.label !== 'string' ||
      !s.label.trim() ||
      !isNum(s.startWeek) ||
      !isNum(s.workloadDelta) ||
      !isNum(s.recoveryDelta) ||
      !isNum(s.trustDelta)
    ) {
      return null;
    }
    if (s.runwayDeltaPerWeek !== undefined && !isNum(s.runwayDeltaPerWeek)) return null;
    out.push({
      id: s.id,
      label: s.label,
      startWeek: s.startWeek,
      workloadDelta: s.workloadDelta,
      recoveryDelta: s.recoveryDelta,
      trustDelta: s.trustDelta,
      ...(s.runwayDeltaPerWeek !== undefined ? { runwayDeltaPerWeek: s.runwayDeltaPerWeek } : {}),
    });
  }
  return out;
}

export async function handleBeyond2030HysteresisRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== TWIN_PATH) return false;
  if (!flagOn('BEYOND2030_HYSTERESIS_TWIN')) return false;

  if (!getVerifiedUserId(req)) {
    sendJson(res, 401, { error: 'Sign in required' });
    return true;
  }
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return true;
  }

  const parsed = await parseJsonBodySafe<unknown>(req, res);
  if (!isObj(parsed)) {
    if (!res.headersSent) sendJson(res, 400, { error: 'Invalid JSON body' });
    return true;
  }

  const initial = parseInitial(parsed.initial);
  const scenarios = parseScenarios(parsed.scenarios ?? []);
  if (!initial || !scenarios || !isNum(parsed.horizonWeeks)) {
    sendJson(res, 400, { error: 'Invalid hysteresis trajectory payload' });
    return true;
  }
  if (parsed.hysteresisCliffThreshold !== undefined && !isNum(parsed.hysteresisCliffThreshold)) {
    sendJson(res, 400, { error: 'Invalid hysteresisCliffThreshold' });
    return true;
  }

  const input: HysteresisTwinInput = {
    initial,
    horizonWeeks: parsed.horizonWeeks,
    scenarios,
    ...(parsed.hysteresisCliffThreshold !== undefined
      ? { hysteresisCliffThreshold: parsed.hysteresisCliffThreshold }
      : {}),
  };
  sendJson(res, 200, { success: true, report: simulateHysteresisTrajectoryTwin(input) });
  return true;
}
