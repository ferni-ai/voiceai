/**
 * Sentient Mind S1 API Routes:
 * - POST /api/agents/sentient/outcome        — records a completed interaction
 *   outcome for online causal adaptation & WCLS calibration.
 * - GET  /api/agents/sentient/rollout-status — returns unified shadow/canary/live
 *   rollout status across all FRONTIER_* and SENTIENT_* flags in FLAG_MANIFEST.
 *
 * Authenticated via `requireAuth`, bounded via `parseJsonBodySafe`, and gated
 * behind `SENTIENT_ONLINE_CAUSAL_LOOP` (byte-identical off behavior).
 *
 * @module servers/api/routes/sentient-online-loop
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { requireAuth } from '../../../api/auth-middleware.js';
import { flagOn } from '../../../config/env-flag.js';
import type { CoachingStyleArm } from '../../../services/cognitive-loop/index.js';
import {
  evaluateFrontierRolloutStatus,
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
  };
}

export async function handleSentientOnlineLoopRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== OUTCOME_PATH && pathname !== ROLLOUT_PATH) return false;
  if (!flagOn('SENTIENT_ONLINE_CAUSAL_LOOP')) return false;

  const user = await requireAuth(req, res);
  if (!user) return true;

  if (pathname === ROLLOUT_PATH) {
    if (req.method !== 'GET') {
      sendJson(res, 405, { error: 'Method not allowed' });
      return true;
    }
    sendJson(res, 200, { success: true, rollout: evaluateFrontierRolloutStatus() });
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
  if (rec.userId !== undefined && rec.userId !== user.userId) {
    sendJson(res, 403, { error: 'Forbidden: userId mismatch' });
    return true;
  }

  const input = parseOutcomeInput(rec);
  if (!input) {
    sendJson(res, 400, { error: 'Invalid online causal outcome payload' });
    return true;
  }

  const result = await recordOnlineCausalOutcome(user.userId, input);
  sendJson(res, 200, { success: true, result });
  return true;
}
