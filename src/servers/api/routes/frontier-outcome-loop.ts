/**
 * Admin route handler for Closed-Loop Behavioral Outcome & Check-In Optimization.
 *
 * Route: POST /api/feedback/outcome-optimize
 * Caller MUST have already passed `requireAdmin`.
 */

import type { IncomingMessage, ServerResponse } from 'http';

import { parseBody, sendError, sendJSON } from '../../../api/helpers.js';
// eslint-disable-next-line no-restricted-imports -- no tsconfig path alias for services
import {
  optimizeOutcomeCheckinPlan,
  type CheckinArmSpec,
  type CheckinOutcomeRecord,
  type OutcomeKind,
  type OutcomeOptimizerPolicy,
} from '../../../services/platform/outcome-loop-optimizer.js';

const VALID_CHANNELS = new Set(['voice', 'sms', 'push', 'email']);
const VALID_WINDOWS = new Set(['morning', 'midday', 'evening']);
const VALID_FRAMINGS = new Set(['encouraging', 'reflective', 'action_microstep']);
const VALID_OUTCOMES = new Set(['completed', 'partial', 'skipped', 'negative_fatigue']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readNum(obj: Record<string, unknown>, key: string, fallback: number): number {
  const raw = obj[key];
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : fallback;
}

function parseArm(raw: unknown): CheckinArmSpec | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.armId !== 'string' || raw.armId.trim() === '') return null;
  if (typeof raw.channel !== 'string' || !VALID_CHANNELS.has(raw.channel)) return null;
  if (typeof raw.timeWindow !== 'string' || !VALID_WINDOWS.has(raw.timeWindow)) return null;
  if (typeof raw.framingStyle !== 'string' || !VALID_FRAMINGS.has(raw.framingStyle)) return null;
  return {
    armId: raw.armId.trim(),
    channel: raw.channel as CheckinArmSpec['channel'],
    timeWindow: raw.timeWindow as CheckinArmSpec['timeWindow'],
    framingStyle: raw.framingStyle as CheckinArmSpec['framingStyle'],
  };
}

function parseOutcome(raw: unknown): CheckinOutcomeRecord | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.armId !== 'string' || raw.armId.trim() === '') return null;
  if (typeof raw.outcome !== 'string' || !VALID_OUTCOMES.has(raw.outcome)) return null;
  if (typeof raw.observedAtMs !== 'number' || !Number.isFinite(raw.observedAtMs)) return null;
  return {
    armId: raw.armId.trim(),
    outcome: raw.outcome as OutcomeKind,
    observedAtMs: raw.observedAtMs,
  };
}

function parsePolicy(raw: unknown): OutcomeOptimizerPolicy {
  const obj = isRecord(raw) ? raw : {};
  return {
    nowMs: readNum(obj, 'nowMs', Date.now()),
    halfLifeDays: readNum(obj, 'halfLifeDays', 14),
    explorationWeight: readNum(obj, 'explorationWeight', 0.25),
    maxFatigueRate: readNum(obj, 'maxFatigueRate', 0.2),
    maxConsecutiveSkips: readNum(obj, 'maxConsecutiveSkips', 3),
    baseCadenceHours: readNum(obj, 'baseCadenceHours', 24),
    maxCadenceHours: readNum(obj, 'maxCadenceHours', 168),
  };
}

export async function handleFrontierOutcomeLoopRoute(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  const body = await parseBody<Record<string, unknown>>(req);
  if (!isRecord(body) || !Array.isArray(body.arms)) {
    sendError(res, 'Request body must include an arms array', 400);
    return;
  }

  const arms = body.arms.map(parseArm).filter((a): a is CheckinArmSpec => a !== null);
  if (arms.length !== body.arms.length) {
    sendError(
      res,
      'Every arm must include valid armId, channel, timeWindow, and framingStyle',
      400
    );
    return;
  }

  const rawOutcomes = Array.isArray(body.outcomes) ? body.outcomes : [];
  const outcomes = rawOutcomes
    .map(parseOutcome)
    .filter((o): o is CheckinOutcomeRecord => o !== null);
  if (outcomes.length !== rawOutcomes.length) {
    sendError(res, 'Every outcome must include armId, valid outcome kind, and observedAtMs', 400);
    return;
  }

  const plan = optimizeOutcomeCheckinPlan(arms, outcomes, parsePolicy(body.policy));
  sendJSON(res, plan);
}
