/**
 * Sentient Mind S1 Internal Admin API Routes:
 * - POST /api/agents/sentient/outcome        — internal server/admin ingestion of
 *   server-observed interaction outcomes for online causal adaptation & WCLS.
 * - GET  /api/agents/sentient/rollout-status — admin rollout control plane across
 *   FRONTIER_* and SENTIENT_* flags with live promotion-gate computation.
 *
 * Strictly admin-gated via `requireAdmin`, bounded via `parseJsonBodySafe`, and
 * flag-gated behind `SENTIENT_ONLINE_CAUSAL_LOOP` (byte-identical off behavior).
 *
 * @module servers/api/routes/sentient-online-loop
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { requireAdmin } from '../../../api/auth-middleware.js';
import { flagOn } from '../../../config/env-flag.js';
import type { CoachingStyleArm } from '../../../services/cognitive-loop/index.js';
import type { HumanAgencySignals } from '../../../services/mccl-agency/index.js';
import {
  evaluateFrontierRolloutStatus,
  loadStoredRolloutGateInput,
  recordOnlineCausalOutcome,
  type OnlineCausalOutcomeInput,
} from '../../../services/sentient-mind/online-causal-learner.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';

const OUTCOME_PATH = '/api/agents/sentient/outcome';
const ROLLOUT_PATH = '/api/agents/sentient/rollout-status';

const VALID_STYLES: ReadonlySet<string> = new Set<CoachingStyleArm>([
  'socratic_question',
  'direct_reframe',
  'micro_action',
  'warm_validation',
  'intentional_silence',
]);

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function parseAgencySignals(raw: unknown): HumanAgencySignals | null | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const a = raw as Record<string, unknown>;
  if (
    !isFiniteNum(a.independentDecisionsCount) ||
    !isFiniteNum(a.realWorldFollowThroughRate) ||
    !isFiniteNum(a.calmEnergyScore) ||
    !isFiniteNum(a.humanConnectionRatio) ||
    !isFiniteNum(a.reassuranceLoopCount) ||
    !isFiniteNum(a.unsolicitedCheckInDependency)
  ) {
    return null;
  }
  return {
    independentDecisionsCount: a.independentDecisionsCount,
    realWorldFollowThroughRate: a.realWorldFollowThroughRate,
    calmEnergyScore: a.calmEnergyScore,
    humanConnectionRatio: a.humanConnectionRatio,
    reassuranceLoopCount: a.reassuranceLoopCount,
    unsolicitedCheckInDependency: a.unsolicitedCheckInDependency,
  };
}

function parseOutcomeInput(body: Record<string, unknown>): OnlineCausalOutcomeInput | null {
  if (typeof body.styleArm !== 'string' || !VALID_STYLES.has(body.styleArm)) return null;
  if (body.actionSent !== 0 && body.actionSent !== 1) return null;
  if (!isFiniteNum(body.propensity) || body.propensity < 0.05 || body.propensity > 0.95) {
    return null;
  }
  if (!isFiniteNum(body.stateScore) || body.stateScore < 0 || body.stateScore > 1) return null;
  if (!isFiniteNum(body.outcomeDelta) || body.outcomeDelta < -1 || body.outcomeDelta > 1) {
    return null;
  }
  if (body.observedEnergy !== undefined && !isFiniteNum(body.observedEnergy)) return null;
  if (body.observedStress !== undefined && !isFiniteNum(body.observedStress)) return null;
  if (body.observedCognitiveLoad !== undefined && !isFiniteNum(body.observedCognitiveLoad)) {
    return null;
  }
  const agencySignals = parseAgencySignals(body.agencySignals);
  if (agencySignals === null) return null;

  return {
    styleArm: body.styleArm as CoachingStyleArm,
    actionSent: body.actionSent,
    propensity: body.propensity,
    stateScore: body.stateScore,
    outcomeDelta: body.outcomeDelta,
    ...(body.observedEnergy !== undefined ? { observedEnergy: body.observedEnergy } : {}),
    ...(body.observedStress !== undefined ? { observedStress: body.observedStress } : {}),
    ...(body.observedCognitiveLoad !== undefined
      ? { observedCognitiveLoad: body.observedCognitiveLoad }
      : {}),
    ...(agencySignals ? { agencySignals } : {}),
  };
}

export async function handleSentientOnlineLoopRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== OUTCOME_PATH && pathname !== ROLLOUT_PATH) return false;
  if (!flagOn('SENTIENT_ONLINE_CAUSAL_LOOP')) return false;

  const admin = await requireAdmin(req, res);
  if (!admin) return true;

  if (pathname === ROLLOUT_PATH) {
    if (req.method !== 'GET') {
      sendJson(res, 405, { error: 'Method not allowed' });
      return true;
    }
    const urlObj = new URL(req.url ?? ROLLOUT_PATH, 'http://localhost');
    const targetUserId = urlObj.searchParams.get('userId') ?? admin.userId;
    const gateInput = await loadStoredRolloutGateInput(targetUserId);
    sendJson(res, 200, {
      success: true,
      rollout: evaluateFrontierRolloutStatus(process.env, gateInput),
    });
    return true;
  }

  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return true;
  }

  const parsed = await parseJsonBodySafe<unknown>(req, res);
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    if (!res.headersSent) sendJson(res, 400, { error: 'Invalid JSON body' });
    return true;
  }

  const rec = parsed as Record<string, unknown>;
  const targetUserId =
    typeof rec.userId === 'string' && rec.userId.trim() ? rec.userId.trim() : admin.userId;

  const input = parseOutcomeInput(rec);
  if (!input) {
    sendJson(res, 400, { error: 'Invalid online causal outcome payload' });
    return true;
  }

  const result = await recordOnlineCausalOutcome(targetUserId, input);
  sendJson(res, 200, { success: true, result });
  return true;
}
