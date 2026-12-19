/**
 * Post-Frontier P3 API Routes (mounted in `bootstrap/feature-routes.ts`):
 * - POST /api/frontier/post-frontier/ulysses
 * - POST /api/frontier/post-frontier/theory-of-mind
 * - POST /api/frontier/post-frontier/zpd-scaffolding
 *
 * Authenticated via `getVerifiedUserId`, bounded via `parseJsonBodySafe`,
 * and gated behind `POST_FRONTIER_TOM_ULYSSES` (default `off`).
 *
 * @module servers/api/routes/post-frontier-tom
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { flagOn } from '../../../config/env-flag.js';
import type { HumanAgencySignals } from '../../../services/mccl-agency/index.js';
import {
  analyzeRelationshipToM,
  evaluateUlyssesContract,
  evaluateZpdScaffolding,
  type RelationshipAxisBelief,
  type UlyssesContractInput,
  type ZpdScaffoldingInput,
} from '../../../services/post-frontier/tom-ulysses-zpd.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';
import { getVerifiedUserId } from '../request-identity.js';

const ULYSSES_PATH = '/api/frontier/post-frontier/ulysses';
const TOM_PATH = '/api/frontier/post-frontier/theory-of-mind';
const ZPD_PATH = '/api/frontier/post-frontier/zpd-scaffolding';

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function parseUlysses(b: Record<string, unknown>): UlyssesContractInput | null {
  if (
    typeof b.contractLabel !== 'string' ||
    !b.contractLabel.trim() ||
    !isNum(b.immediateReward) ||
    !isNum(b.delayedLongTermReward) ||
    !isNum(b.delayHours) ||
    b.delayHours <= 0 ||
    !isNum(b.currentFatigueStress) ||
    typeof b.nowIso !== 'string' ||
    !b.nowIso.trim() ||
    !Number.isFinite(Date.parse(b.nowIso))
  ) {
    return null;
  }
  if (b.calmDiscountRateK !== undefined && !isNum(b.calmDiscountRateK)) return null;
  if (b.coolingOffHours !== undefined && !isNum(b.coolingOffHours)) return null;
  if (b.safetyHold !== undefined && typeof b.safetyHold !== 'boolean') return null;

  return {
    contractLabel: b.contractLabel,
    immediateReward: b.immediateReward,
    delayedLongTermReward: b.delayedLongTermReward,
    delayHours: b.delayHours,
    currentFatigueStress: b.currentFatigueStress,
    nowIso: b.nowIso,
    ...(b.calmDiscountRateK !== undefined ? { calmDiscountRateK: b.calmDiscountRateK } : {}),
    ...(b.coolingOffHours !== undefined ? { coolingOffHours: b.coolingOffHours } : {}),
    ...(b.safetyHold !== undefined ? { safetyHold: b.safetyHold } : {}),
  };
}

function parseToM(
  b: Record<string, unknown>
): { otherLabel: string; axes: RelationshipAxisBelief[] } | null {
  if (typeof b.otherLabel !== 'string' || !b.otherLabel.trim()) return null;
  if (!Array.isArray(b.axes) || b.axes.length === 0 || b.axes.length > 8) return null;
  const axes: RelationshipAxisBelief[] = [];
  for (const item of b.axes) {
    if (!isObj(item)) return null;
    if (
      typeof item.axis !== 'string' ||
      !item.axis.trim() ||
      !isNum(item.selfPriority) ||
      !isNum(item.estimatedOtherPriority) ||
      !isNum(item.whatOtherThinksSelfWants)
    ) {
      return null;
    }
    axes.push({
      axis: item.axis,
      selfPriority: item.selfPriority,
      estimatedOtherPriority: item.estimatedOtherPriority,
      whatOtherThinksSelfWants: item.whatOtherThinksSelfWants,
    });
  }
  return { otherLabel: b.otherLabel, axes };
}

function parseZpd(b: Record<string, unknown>): ZpdScaffoldingInput | null {
  if (
    typeof b.domain !== 'string' ||
    !b.domain.trim() ||
    !isNum(b.domainMastery) ||
    !isNum(b.independentStreakCount) ||
    !isObj(b.agencySignals)
  ) {
    return null;
  }
  const a = b.agencySignals;
  if (
    !isNum(a.independentDecisionsCount) ||
    !isNum(a.realWorldFollowThroughRate) ||
    !isNum(a.calmEnergyScore) ||
    !isNum(a.humanConnectionRatio) ||
    !isNum(a.reassuranceLoopCount) ||
    !isNum(a.unsolicitedCheckInDependency)
  ) {
    return null;
  }
  const agencySignals: HumanAgencySignals = {
    independentDecisionsCount: a.independentDecisionsCount,
    realWorldFollowThroughRate: a.realWorldFollowThroughRate,
    calmEnergyScore: a.calmEnergyScore,
    humanConnectionRatio: a.humanConnectionRatio,
    reassuranceLoopCount: a.reassuranceLoopCount,
    unsolicitedCheckInDependency: a.unsolicitedCheckInDependency,
    ...(typeof a.safetyHold === 'boolean' ? { safetyHold: a.safetyHold } : {}),
  };
  return {
    domain: b.domain,
    domainMastery: b.domainMastery,
    independentStreakCount: b.independentStreakCount,
    agencySignals,
  };
}

export async function handlePostFrontierTomRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== ULYSSES_PATH && pathname !== TOM_PATH && pathname !== ZPD_PATH) return false;
  if (!flagOn('POST_FRONTIER_TOM_ULYSSES')) return false;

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

  if (pathname === ULYSSES_PATH) {
    const input = parseUlysses(parsed);
    if (!input) {
      sendJson(res, 400, { error: 'Invalid Ulysses contract payload' });
      return true;
    }
    sendJson(res, 200, { success: true, decision: evaluateUlyssesContract(input) });
    return true;
  }

  if (pathname === TOM_PATH) {
    const input = parseToM(parsed);
    if (!input) {
      sendJson(res, 400, { error: 'Invalid Theory of Mind payload' });
      return true;
    }
    sendJson(res, 200, { success: true, analysis: analyzeRelationshipToM(input) });
    return true;
  }

  const input = parseZpd(parsed);
  if (!input) {
    sendJson(res, 400, { error: 'Invalid ZPD scaffolding payload' });
    return true;
  }
  sendJson(res, 200, { success: true, scaffolding: evaluateZpdScaffolding(input) });
  return true;
}
