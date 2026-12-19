/**
 * Frontier 2027 Cognitive Coaching & Durable Errand Workflow Routes:
 * - POST /api/frontier/coaching/state — 2-layer trait-state Kalman update & conformal intervals
 * - POST /api/frontier/coaching/uplift — contextual uplift move selection & Active Inference ranking
 * - POST /api/frontier/coaching/errand-workflow — durable checkpointable errand workflow state machine
 *
 * Authenticated via `requireAuth`, bounded via `parseJsonBodySafe` plus strict
 * schema/dimension validation, and flag-gated behind `FRONTIER_CAUSAL_COACHING`.
 *
 * @module servers/api/routes/frontier-coaching
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { requireAuth } from '../../../api/auth-middleware.js';
import { flagOn } from '../../../config/env-flag.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';
import {
  conformalInterval,
  createInitialTraitState,
  createUpliftBandit,
  rankActiveInferenceQuestions,
  recordDelayedOutcome,
  selectCoachingMove,
  toCoachingContextVector,
  updateTraitState,
  type CausalUpliftBanditState,
  type TraitStateObservation,
  type TraitStateSnapshot,
} from '../../../services/cognitive/index.js';
import {
  advanceErrandWorkflow,
  createErrandWorkflow,
  markStepsCompensated,
  type ErrandAutonomyTier,
  type ErrandStepOutcome,
  type ErrandStepSpec,
  type ErrandWorkflowCheckpoint,
} from '../../../services/workflows/index.js';
import {
  isCoachingArm,
  isFiniteNum,
  isPlainObject,
  parseBanditState,
  parseContextVector,
  parseQuestionCandidates,
  parseSnapshot,
} from './frontier-coaching-validators.js';

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

const VALID_ERRAND_TIERS: ReadonlySet<string> = new Set<ErrandAutonomyTier>([
  'T0_READ',
  'T1_REVERSIBLE',
  'T2_EXTERNAL_COMM',
  'T3_FINANCIAL',
]);

function isValidErrandSpec(v: unknown): v is ErrandStepSpec {
  if (!isPlainObject(v)) return false;
  return (
    typeof v.stepId === 'string' &&
    typeof v.action === 'string' &&
    typeof v.tier === 'string' &&
    VALID_ERRAND_TIERS.has(v.tier) &&
    typeof v.reversible === 'boolean' &&
    typeof v.idempotencyKey === 'string'
  );
}

function isValidCheckpoint(v: unknown): v is ErrandWorkflowCheckpoint {
  if (!isPlainObject(v)) return false;
  return (
    typeof v.workflowId === 'string' &&
    typeof v.status === 'string' &&
    isFiniteNum(v.currentStepIndex) &&
    Array.isArray(v.steps) &&
    isFiniteNum(v.version)
  );
}

function isValidOutcome(v: unknown): v is ErrandStepOutcome {
  if (!isPlainObject(v)) return false;
  return (
    typeof v.stepId === 'string' &&
    typeof v.idempotencyKey === 'string' &&
    typeof v.ok === 'boolean'
  );
}

function handleErrandWorkflow(res: ServerResponse, body: Record<string, unknown>): true {
  if (body.action === 'create') {
    if (
      typeof body.workflowId !== 'string' ||
      !Array.isArray(body.specs) ||
      !body.specs.every(isValidErrandSpec)
    ) {
      sendJson(res, 400, { error: 'Invalid errand workflow create payload' });
      return true;
    }
    sendJson(res, 200, {
      success: true,
      checkpoint: createErrandWorkflow(body.workflowId, body.specs),
    });
    return true;
  }
  if (body.action === 'advance') {
    if (!isValidCheckpoint(body.checkpoint)) {
      sendJson(res, 400, { error: 'Invalid errand workflow checkpoint' });
      return true;
    }
    if (body.outcome !== undefined && !isValidOutcome(body.outcome)) {
      sendJson(res, 400, { error: 'Invalid errand step outcome' });
      return true;
    }
    const result = advanceErrandWorkflow(body.checkpoint, body.outcome);
    sendJson(res, 200, { success: true, ...result });
    return true;
  }
  if (body.action === 'compensate') {
    if (
      !isValidCheckpoint(body.checkpoint) ||
      !Array.isArray(body.compensatedStepIds) ||
      !body.compensatedStepIds.every((id): id is string => typeof id === 'string')
    ) {
      sendJson(res, 400, { error: 'Invalid errand compensation payload' });
      return true;
    }
    sendJson(res, 200, {
      success: true,
      checkpoint: markStepsCompensated(body.checkpoint, body.compensatedStepIds),
    });
    return true;
  }
  sendJson(res, 400, { error: 'Unknown errand workflow action' });
  return true;
}

export async function handleFrontierCoachingRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (
    pathname !== '/api/frontier/coaching/state' &&
    pathname !== '/api/frontier/coaching/uplift' &&
    pathname !== '/api/frontier/coaching/errand-workflow'
  ) {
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
  if (parsed === null || !isPlainObject(parsed)) {
    if (!res.headersSent) sendJson(res, 400, { error: 'Invalid JSON body' });
    return true;
  }
  const body = parsed;

  if (pathname === '/api/frontier/coaching/errand-workflow') {
    return handleErrandWorkflow(res, body);
  }

  if (pathname === '/api/frontier/coaching/state') {
    let prior: TraitStateSnapshot;
    if (body.snapshot === undefined) {
      prior = createInitialTraitState();
    } else {
      const validSnap = parseSnapshot(body.snapshot);
      if (!validSnap) {
        sendJson(res, 400, { error: 'Invalid trait-state snapshot payload' });
        return true;
      }
      prior = validSnap;
    }
    if (body.observation !== undefined && !isPlainObject(body.observation)) {
      sendJson(res, 400, { error: 'Invalid observation payload' });
      return true;
    }
    const obs = (body.observation as TraitStateObservation | undefined) ?? {};
    const next = updateTraitState(prior, obs);
    sendJson(res, 200, {
      success: true,
      snapshot: next,
      contextVector: toCoachingContextVector(next),
      calibrated: {
        directnessPreference: conformalInterval(next.traits.directnessPreference),
        challengeAppetite: conformalInterval(next.traits.challengeAppetite),
        energyReserve: conformalInterval(next.liveState.energyReserve),
        stressLevel: conformalInterval(next.liveState.stressLevel),
      },
    });
    return true;
  }

  let bandit: CausalUpliftBanditState;
  if (body.bandit === undefined) {
    bandit = createUpliftBandit(5);
  } else {
    const validBandit = parseBanditState(body.bandit);
    if (!validBandit) {
      sendJson(res, 400, { error: 'Invalid bandit state payload' });
      return true;
    }
    bandit = validBandit;
  }

  let context = [1, 0.6, 0.35, 0.4, 0.5];
  if (body.contextVector !== undefined) {
    const validCtx = parseContextVector(body.contextVector);
    if (!validCtx) {
      sendJson(res, 400, { error: 'Invalid contextVector payload' });
      return true;
    }
    context = validCtx;
  }

  if (body.outcome !== undefined) {
    if (
      !isPlainObject(body.outcome) ||
      !isCoachingArm(body.outcome.arm) ||
      !isFiniteNum(body.outcome.reward)
    ) {
      sendJson(res, 400, { error: 'Invalid delayed outcome payload' });
      return true;
    }
    let outcomeCtx = context;
    if (body.outcome.contextVector !== undefined) {
      const validOutCtx = parseContextVector(body.outcome.contextVector);
      if (!validOutCtx) {
        sendJson(res, 400, { error: 'Invalid delayed outcome contextVector' });
        return true;
      }
      outcomeCtx = validOutCtx;
    }
    bandit = recordDelayedOutcome(bandit, body.outcome.arm, outcomeCtx, body.outcome.reward);
  }

  let rankedQuestions: ReturnType<typeof rankActiveInferenceQuestions> | undefined;
  if (body.questionCandidates !== undefined) {
    const validQuestions = parseQuestionCandidates(body.questionCandidates);
    if (!validQuestions) {
      sendJson(res, 400, { error: 'Invalid questionCandidates payload' });
      return true;
    }
    rankedQuestions = rankActiveInferenceQuestions(validQuestions);
  }

  const selection = selectCoachingMove(bandit, context);
  sendJson(res, 200, {
    success: true,
    bandit,
    selection,
    ...(rankedQuestions ? { rankedQuestions } : {}),
  });
  return true;
}
