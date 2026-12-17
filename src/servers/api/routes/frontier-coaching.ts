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

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown> | null> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      try {
        const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(
          typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
            ? (parsed as Record<string, unknown>)
            : null
        );
      } catch {
        resolve(null);
      }
    });
    req.on('error', () => resolve(null));
  });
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

  const body = await readJsonBody(req);
  if (!body) {
    sendJson(res, 400, { error: 'Invalid JSON body' });
    return true;
  }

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
