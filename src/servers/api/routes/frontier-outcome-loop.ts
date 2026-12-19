/**
 * Frontier Admin Route: Closed-Loop Behavioral Outcome & Proactive Check-In Scorer.
 *
 * Mounted behind `requireAdmin` at `POST /api/admin/analytics/outcome-loop-score`.
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { parseBody, sendError, sendJSON } from '../../../api/helpers.js';
// eslint-disable-next-line no-restricted-imports -- no tsconfig path alias for services
import {
  scoreOutcomeLoops,
  type OutcomeArmMetrics,
  type OutcomeLoopInput,
} from '../../../services/platform/outcome-loop-scorer.js';

interface OutcomeLoopBody {
  arms?: unknown;
  minSampleSize?: number;
  maxOptOutRate?: number;
  minPromotionUplift?: number;
}

const VALID_TRIGGERS = new Set<OutcomeArmMetrics['triggerType']>([
  'checkin',
  'memory-nudge',
  'follow-through',
  'reminder',
]);

function parseSingleArm(item: unknown): OutcomeArmMetrics | null {
  if (typeof item !== 'object' || item === null) return null;
  const c = item as Record<string, unknown>;
  if (
    typeof c.armId !== 'string' ||
    typeof c.triggerType !== 'string' ||
    !VALID_TRIGGERS.has(c.triggerType as OutcomeArmMetrics['triggerType']) ||
    typeof c.deliveredCount !== 'number' ||
    typeof c.positiveOutcomeCount !== 'number' ||
    typeof c.optOutOrDismissCount !== 'number' ||
    typeof c.baselineOutcomeRate !== 'number'
  ) {
    return null;
  }
  return {
    armId: c.armId,
    triggerType: c.triggerType as OutcomeArmMetrics['triggerType'],
    deliveredCount: c.deliveredCount,
    positiveOutcomeCount: c.positiveOutcomeCount,
    optOutOrDismissCount: c.optOutOrDismissCount,
    baselineOutcomeRate: c.baselineOutcomeRate,
  };
}

function parseArms(raw: unknown): OutcomeArmMetrics[] | null {
  if (!Array.isArray(raw)) return null;
  const arms: OutcomeArmMetrics[] = [];
  for (const item of raw) {
    const parsed = parseSingleArm(item);
    if (!parsed) return null;
    arms.push(parsed);
  }
  return arms;
}

export async function handleFrontierOutcomeLoopRoute(
  req: IncomingMessage,
  res: ServerResponse
): Promise<boolean> {
  const body = await parseBody<OutcomeLoopBody>(req);
  if (body === null || typeof body !== 'object') {
    sendError(res, 'Request body must be valid JSON', 400);
    return true;
  }

  const arms = parseArms(body.arms);
  if (arms === null) {
    sendError(res, 'arms must be an array of OutcomeArmMetrics records', 400);
    return true;
  }

  const input: OutcomeLoopInput = {
    arms,
    minSampleSize: body.minSampleSize,
    maxOptOutRate: body.maxOptOutRate,
    minPromotionUplift: body.minPromotionUplift,
  };

  sendJSON(res, { report: scoreOutcomeLoops(input) });
  return true;
}
