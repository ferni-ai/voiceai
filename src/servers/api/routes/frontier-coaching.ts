/**
 * Frontier 2027 Cognitive Coaching Routes:
 * - POST /api/frontier/coaching/state — 2-layer trait-state Kalman update & conformal intervals
 * - POST /api/frontier/coaching/uplift — contextual uplift move selection & Active Inference ranking
 *
 * Authenticated via `requireAuth` and flag-gated behind `FRONTIER_CAUSAL_COACHING`
 * (byte-identical off behavior when flag is off).
 *
 * @module servers/api/routes/frontier-coaching
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { requireAuth } from '../../../api/auth-middleware.js';
import { flagOn } from '../../../config/env-flag.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';
import {
  COACHING_ARMS,
  conformalInterval,
  createInitialTraitState,
  createUpliftBandit,
  rankActiveInferenceQuestions,
  recordDelayedOutcome,
  selectCoachingMove,
  toCoachingContextVector,
  updateTraitState,
  type ActiveInferenceCandidate,
  type CausalUpliftBanditState,
  type CoachingArm,
  type TraitStateObservation,
  type TraitStateSnapshot,
} from '../../../services/cognitive/index.js';

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function isCoachingArm(value: unknown): value is CoachingArm {
  return typeof value === 'string' && (COACHING_ARMS as readonly string[]).includes(value);
}

export async function handleFrontierCoachingRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== '/api/frontier/coaching/state' && pathname !== '/api/frontier/coaching/uplift') {
    return false;
  }
  if (!flagOn('FRONTIER_CAUSAL_COACHING')) return false;

  const auth = await requireAuth(req, res);
  if (!auth) return true;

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

  if (pathname === '/api/frontier/coaching/state') {
    const prior = (body.snapshot as TraitStateSnapshot | undefined) ?? createInitialTraitState();
    const obs = (body.observation as TraitStateObservation | undefined) ?? {};
    const next = updateTraitState(prior, obs);
    const contextVector = toCoachingContextVector(next);
    sendJson(res, 200, {
      success: true,
      snapshot: next,
      contextVector,
      calibrated: {
        directnessPreference: conformalInterval(next.traits.directnessPreference),
        challengeAppetite: conformalInterval(next.traits.challengeAppetite),
        energyReserve: conformalInterval(next.liveState.energyReserve),
        stressLevel: conformalInterval(next.liveState.stressLevel),
      },
    });
    return true;
  }

  let bandit = (body.bandit as CausalUpliftBanditState | undefined) ?? createUpliftBandit(5);
  const context = Array.isArray(body.contextVector)
    ? (body.contextVector as number[])
    : [1, 0.6, 0.35, 0.4, 0.5];

  if (body.outcome && typeof body.outcome === 'object') {
    const out = body.outcome as Record<string, unknown>;
    if (!isCoachingArm(out.arm) || typeof out.reward !== 'number') {
      sendJson(res, 400, { error: 'Invalid delayed outcome payload' });
      return true;
    }
    const outcomeCtx = Array.isArray(out.contextVector) ? (out.contextVector as number[]) : context;
    bandit = recordDelayedOutcome(bandit, out.arm, outcomeCtx, out.reward);
  }

  const selection = selectCoachingMove(bandit, context);
  const candidates = Array.isArray(body.questionCandidates)
    ? rankActiveInferenceQuestions(body.questionCandidates as ActiveInferenceCandidate[])
    : undefined;

  sendJson(res, 200, {
    success: true,
    bandit,
    selection,
    ...(candidates ? { rankedQuestions: candidates } : {}),
  });
  return true;
}
