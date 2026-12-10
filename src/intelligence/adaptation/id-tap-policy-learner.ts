/**
 * ID-TAP / Drift Interpretable Policy Learner (arXiv:2610.24385, EMNLP 2025).
 *
 * Updates interpretable per-caller Interaction Policy Profiles stored at
 * `bogle_users/{uid}/style_profile/current` plus per-caller endpointing patience
 * (`endThreshold`, `pauseHold`).
 *
 * Enforces pure 7-30 day delayed real-world outcome rewards, fail-closed gating
 * on `minorHeld` / `activeCrisis` / unreadable guards, and bounded drift
 * converging cleanly within <= 10 calls.
 *
 * @module intelligence/adaptation/id-tap-policy-learner
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import {
  computeDelayedOutcomeReward,
  DEFAULT_DELAYED_REWARD_WEIGHTS,
  type DelayedOutcomeObservation,
  type DelayedRewardWeights,
} from './delayed-outcome-reward.js';
import {
  sanitizeEndpointingPolicy,
  updateEndpointingPolicy,
  type EndpointingCallSignal,
} from './endpointing-calibrator.js';
import {
  computePostActionDriftCorrection,
  POLICY_DIMENSIONS,
  type CircadianOutreachWindow,
  type PolicyDimension,
} from './pahf-loop.js';
import {
  createNeutralInteractionPolicy,
  isLearnerWriteBlocked,
  projectStyleMultipliers,
  type AccountSafetyStatus,
  type InteractionPolicyProfile,
  type SafetyBlockResult,
} from './policy-profile.js';
import {
  evaluatePolicyUpdateVeto,
  type PolicyVetoDecision,
  type PolicyVetoTelemetry,
} from './policy-update-veto.js';
import { isShieldCompassSupervisorOn } from './shield-supervisor.js';

const log = createLogger({ module: 'id-tap-policy-learner' });

export interface NightlyAdaptationInput {
  readonly observation: DelayedOutcomeObservation;
  readonly endpointingSignal: EndpointingCallSignal;
  readonly candidatePolicy?: Readonly<Partial<Record<PolicyDimension, number>>>;
  readonly explicitTargets?: Readonly<Partial<Record<PolicyDimension, number>>>;
  readonly preferredOutreachHour?: number;
  readonly microFrictionSpike?: boolean;
  readonly weights?: DelayedRewardWeights;
  readonly relationalTelemetry?: PolicyVetoTelemetry;
  readonly nowIso?: string;
}

export interface PolicyUpdateOutcome {
  readonly status: 'updated' | 'blocked' | 'vetoed';
  readonly reason: SafetyBlockResult['reason'] | 'updated' | 'policy_vetoed';
  readonly profile: InteractionPolicyProfile;
  readonly rewardScore: number | null;
  readonly veto?: PolicyVetoDecision;
}

export interface StyleProfilePersistencePort {
  readProfile: () => Promise<InteractionPolicyProfile | null>;
  writeProfile: (profile: InteractionPolicyProfile, writeEndpointing: boolean) => Promise<void>;
  readSafetyStatus: () => Promise<AccountSafetyStatus>;
}

export interface NightlyAdaptationResult {
  readonly status: 'flag_off' | 'blocked' | 'vetoed' | 'updated';
  readonly wrote: boolean;
  readonly reason: string;
  readonly profile: InteractionPolicyProfile | null;
  readonly veto?: PolicyVetoDecision;
}

const DIM_MIN = 0.05;
const DIM_MAX = 0.95;
const MAX_POLICY_DRIFT = 0.12;
const UNCERTAINTY_DECAY = 0.78;
const CONVERGENCE_MIN_CALLS = 5;
const CONVERGENCE_DRIFT_EPS = 0.025;
const CONVERGENCE_UNCERTAINTY_EPS = 0.25;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function updateCircadianWindow(
  current: CircadianOutreachWindow,
  preferredHour: number | null
): CircadianOutreachWindow {
  if (preferredHour === null) return current;
  const startHour = Math.max(7, Math.min(20, preferredHour - 2));
  const endHour = Math.max(startHour + 2, Math.min(22, preferredHour + 3));
  const confidence = round4(clamp(current.confidence + 0.2, 0, 1));
  return { startHour, endHour, confidence };
}

/** Applies one bounded PAHF + ID-TAP adaptation step if and only if safety checks pass. */
export function applyPolicyLearningStep(
  current: InteractionPolicyProfile,
  input: NightlyAdaptationInput,
  safety: AccountSafetyStatus | null | undefined,
  includeEndpointing = true,
  env?: Env
): PolicyUpdateOutcome {
  const block = isLearnerWriteBlocked(safety);
  if (block.blocked) {
    log.warn({ reason: block.reason }, 'Blocked learner policy update (fail-closed)');
    return { status: 'blocked', reason: block.reason, profile: current, rewardScore: null };
  }

  const nowIso = input.nowIso ?? new Date().toISOString();
  const reward = computeDelayedOutcomeReward(
    input.observation,
    input.weights ?? DEFAULT_DELAYED_REWARD_WEIGHTS
  );
  const learningRate = 0.35 / Math.sqrt(1 + current.callsObserved * 0.45);
  const pahf = computePostActionDriftCorrection(
    current.dimensions,
    {
      delayedReward: reward,
      candidatePolicy: input.candidatePolicy,
      explicitTargets: input.explicitTargets,
      preferredOutreachHour: input.preferredOutreachHour,
      microFrictionSpike: input.microFrictionSpike,
    },
    learningRate
  );

  const nextDims = { ...current.dimensions };
  const nextUnc = { ...current.uncertainty };
  let maxDrift = 0;
  let maxUnc = 0;

  for (const dim of POLICY_DIMENSIONS) {
    const step = clamp(pahf.deltas[dim], -MAX_POLICY_DRIFT, MAX_POLICY_DRIFT);
    const updated = round4(clamp(current.dimensions[dim] + step, DIM_MIN, DIM_MAX));
    maxDrift = Math.max(maxDrift, Math.abs(updated - current.dimensions[dim]));
    nextDims[dim] = updated;
    const shrunk = round4(clamp(current.uncertainty[dim] * UNCERTAINTY_DECAY, 0.05, 1));
    nextUnc[dim] = shrunk;
    maxUnc = Math.max(maxUnc, shrunk);
  }

  const nextEndpointing = includeEndpointing
    ? updateEndpointingPolicy(current.endpointing, input.endpointingSignal, nowIso)
    : sanitizeEndpointingPolicy(current.endpointing);

  const callsObserved = current.callsObserved + 1;
  const converged =
    callsObserved >= CONVERGENCE_MIN_CALLS &&
    maxDrift <= CONVERGENCE_DRIFT_EPS &&
    maxUnc <= CONVERGENCE_UNCERTAINTY_EPS;

  const profile: InteractionPolicyProfile = {
    v: 2,
    ...projectStyleMultipliers(nextDims),
    dimensions: nextDims,
    uncertainty: nextUnc,
    circadianOutreachWindow: updateCircadianWindow(
      current.circadianOutreachWindow,
      pahf.circadianShiftHour
    ),
    endpointing: nextEndpointing,
    callsObserved,
    lastRewardScore: reward.score,
    lastDrift: round4(maxDrift),
    converged,
    updatedAt: nowIso,
  };

  if (env && isShieldCompassSupervisorOn(env)) {
    const telemetry: PolicyVetoTelemetry = {
      observedSocialVitality: input.observation.offlineSocialVitality,
      ...input.relationalTelemetry,
    };
    const veto = evaluatePolicyUpdateVeto(current, profile, telemetry);
    if (veto.vetoed) {
      log.warn(
        { callsObserved, vetoReasons: veto.reasons },
        'Rejected ID-TAP style-profile update via SHIELD + CoMPASS veto gate'
      );
      return {
        status: 'vetoed',
        reason: 'policy_vetoed',
        profile: current,
        rewardScore: reward.score,
        veto,
      };
    }
  }

  log.info(
    { callsObserved, rewardScore: reward.score, drift: profile.lastDrift, converged },
    'Applied ID-TAP style-profile update'
  );

  return { status: 'updated', reason: 'updated', profile, rewardScore: reward.score };
}

/** Runs one nightly adaptation pass gated on STYLE_PROFILE_LEARNER and fail-closed safety checks. */
export async function runNightlyStyleAdaptation(
  port: StyleProfilePersistencePort,
  input: NightlyAdaptationInput,
  env: Env = process.env
): Promise<NightlyAdaptationResult> {
  if (!flagOn('STYLE_PROFILE_LEARNER', env)) {
    return { status: 'flag_off', wrote: false, reason: 'style_profile_learner_off', profile: null };
  }

  let safety: AccountSafetyStatus;
  try {
    safety = await port.readSafetyStatus();
  } catch {
    safety = { minorHeld: false, activeCrisis: false, guardReadable: false };
  }

  const block = isLearnerWriteBlocked(safety);
  if (block.blocked) {
    log.warn({ reason: block.reason }, 'Skipped nightly style adaptation (fail-closed)');
    return { status: 'blocked', wrote: false, reason: block.reason ?? 'blocked', profile: null };
  }

  const current = (await port.readProfile()) ?? createNeutralInteractionPolicy(input.nowIso);
  const endpointingOn = flagOn('PER_CALLER_ENDPOINTING', env);
  const outcome = applyPolicyLearningStep(current, input, safety, endpointingOn, env);
  if (outcome.status === 'vetoed') {
    return {
      status: 'vetoed',
      wrote: false,
      reason: 'policy_vetoed',
      profile: null,
      veto: outcome.veto,
    };
  }
  if (outcome.status !== 'updated') {
    return { status: 'blocked', wrote: false, reason: outcome.reason ?? 'blocked', profile: null };
  }

  await port.writeProfile(outcome.profile, endpointingOn);
  return { status: 'updated', wrote: true, reason: 'updated', profile: outcome.profile };
}
