/**
 * PAHF Dual-Channel Learning Loop (arXiv:2602.16173).
 *
 * Channel 1 (Pre-Action): identifies high-uncertainty policy dimensions before acting
 * so the caller can clarify preferences without unwanted drift.
 * Channel 2 (Post-Action): integrates delayed-outcome rewards, explicit caller
 * preference signals, and micro-friction spikes into bounded drift corrections.
 *
 * @module intelligence/adaptation/pahf-loop
 */

import { createLogger } from '../../utils/safe-logger.js';
import type { DelayedOutcomeRewardResult } from './delayed-outcome-reward.js';

const log = createLogger({ module: 'pahf-loop' });

export const POLICY_DIMENSIONS = [
  'directness',
  'challenge_tolerance',
  'utterance_brevity',
  'socratic_vs_directive',
  'humor_density',
] as const;

export type PolicyDimension = (typeof POLICY_DIMENSIONS)[number];

export interface CircadianOutreachWindow {
  /** Inclusive local start hour in [0, 23]. */
  readonly startHour: number;
  /** Inclusive local end hour in [0, 23]. */
  readonly endHour: number;
  /** Confidence in [0, 1]. */
  readonly confidence: number;
}

export interface PreActionDecision {
  readonly shouldClarify: boolean;
  readonly targetDimension: PolicyDimension | null;
  readonly reason: 'high_uncertainty' | 'low_uncertainty' | 'cooldown';
  readonly uncertainty: number;
}

export interface PostActionFeedback {
  readonly delayedReward: DelayedOutcomeRewardResult;
  /** Optional explicit preference target in [0, 1] from pre-action clarification or caller note. */
  readonly explicitTargets?: Readonly<Partial<Record<PolicyDimension, number>>>;
  /** Candidate policy settings explored during the call. */
  readonly candidatePolicy?: Readonly<Partial<Record<PolicyDimension, number>>>;
  /** Optional local hour (0..23) when the caller showed strong follow-through. */
  readonly preferredOutreachHour?: number;
  /** True when micro-friction spiked (e.g. repeated barge-in or memory retraction). */
  readonly microFrictionSpike?: boolean;
}

export interface PahfChannelUpdate {
  readonly deltas: Readonly<Record<PolicyDimension, number>>;
  readonly circadianShiftHour: number | null;
  readonly channel: 'pre_action' | 'post_action' | 'dual';
  readonly driftMagnitude: number;
}

const PRE_ACTION_UNCERTAINTY_THRESHOLD = 0.65;
const MAX_PAHF_STEP_DELTA = 0.12;
const EXPLICIT_CLARIFICATION_WEIGHT = 0.45;
const MICRO_FRICTION_DAMPING = 0.5;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

/**
 * Channel 1 (Pre-Action): decides whether a policy dimension is ambiguous enough
 * to warrant a lightweight pre-action clarification. Never asks on every call.
 */
export function evaluatePreActionClarification(
  uncertainty: Readonly<Record<PolicyDimension, number>>,
  callsObserved: number,
  recentlyClarified = false
): PreActionDecision {
  if (recentlyClarified) {
    log.debug({ callsObserved, reason: 'cooldown' }, 'PAHF pre-action clarification skipped');
    return {
      shouldClarify: false,
      targetDimension: null,
      reason: 'cooldown',
      uncertainty: 0,
    };
  }

  let bestDim: PolicyDimension = POLICY_DIMENSIONS[0];
  let bestUncertainty = -1;
  for (const dim of POLICY_DIMENSIONS) {
    const u = Number.isFinite(uncertainty[dim]) ? clamp(uncertainty[dim], 0, 1) : 1;
    if (u > bestUncertainty) {
      bestUncertainty = u;
      bestDim = dim;
    }
  }

  const shouldClarify = bestUncertainty >= PRE_ACTION_UNCERTAINTY_THRESHOLD && callsObserved < 6;
  const reason = shouldClarify ? 'high_uncertainty' : 'low_uncertainty';

  log.debug(
    {
      callsObserved,
      shouldClarify,
      targetDimension: shouldClarify ? bestDim : 'none',
      uncertainty: round4(bestUncertainty),
    },
    'PAHF pre-action ambiguity evaluated'
  );

  return {
    shouldClarify,
    targetDimension: shouldClarify ? bestDim : null,
    reason,
    uncertainty: round4(bestUncertainty),
  };
}

/**
 * Channel 2 (Post-Action): computes bounded per-dimension policy updates from
 * delayed real-world reward, explicit preference clarifications, and drift signals.
 */
export function computePostActionDriftCorrection(
  currentValues: Readonly<Record<PolicyDimension, number>>,
  feedback: PostActionFeedback,
  learningRate: number
): PahfChannelUpdate {
  const lr = clamp(Number.isFinite(learningRate) ? learningRate : 0.15, 0.01, 0.5);
  const reward = clamp(feedback.delayedReward.score, -1, 1);
  const frictionScale = feedback.microFrictionSpike ? MICRO_FRICTION_DAMPING : 1;
  const hasExplicit = Boolean(
    feedback.explicitTargets && Object.keys(feedback.explicitTargets).length > 0
  );
  const hasCandidate = Boolean(
    feedback.candidatePolicy && Object.keys(feedback.candidatePolicy).length > 0
  );

  const deltas: Record<PolicyDimension, number> = {
    directness: 0,
    challenge_tolerance: 0,
    utterance_brevity: 0,
    socratic_vs_directive: 0,
    humor_density: 0,
  };

  let maxAbsDelta = 0;

  for (const dim of POLICY_DIMENSIONS) {
    const current = clamp(currentValues[dim], 0, 1);
    let rawDelta = 0;

    const explicitTarget = feedback.explicitTargets?.[dim];
    if (typeof explicitTarget === 'number' && Number.isFinite(explicitTarget)) {
      const clampedTarget = clamp(explicitTarget, 0, 1);
      rawDelta += (clampedTarget - current) * EXPLICIT_CLARIFICATION_WEIGHT;
    }

    const candidate = feedback.candidatePolicy?.[dim];
    if (typeof candidate === 'number' && Number.isFinite(candidate)) {
      const direction = clamp(candidate, 0, 1) - current;
      // Positive delayed reward reinforces the explored direction; negative moves away from it.
      rawDelta += direction * reward * lr * frictionScale;
    } else if (feedback.microFrictionSpike && dim === 'utterance_brevity') {
      // Micro-friction spikes nudge slightly shorter turns to reduce barge-ins.
      rawDelta += 0.04 * lr;
    }

    const bounded = round4(clamp(rawDelta, -MAX_PAHF_STEP_DELTA, MAX_PAHF_STEP_DELTA));
    deltas[dim] = bounded;
    maxAbsDelta = Math.max(maxAbsDelta, Math.abs(bounded));
  }

  const preferredHour = feedback.preferredOutreachHour;
  const circadianShiftHour =
    typeof preferredHour === 'number' &&
    Number.isInteger(preferredHour) &&
    preferredHour >= 0 &&
    preferredHour <= 23 &&
    reward > 0
      ? preferredHour
      : null;

  const channel: PahfChannelUpdate['channel'] =
    hasExplicit && hasCandidate ? 'dual' : hasExplicit ? 'pre_action' : 'post_action';

  log.info(
    {
      channel,
      driftMagnitude: round4(maxAbsDelta),
      rewardScore: reward,
      hasCircadianShift: circadianShiftHour !== null,
    },
    'PAHF post-action drift correction computed'
  );

  return {
    deltas,
    circadianShiftHour,
    channel,
    driftMagnitude: round4(maxAbsDelta),
  };
}
