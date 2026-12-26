/**
 * Nightly Dream — Style-Profile & Per-Caller Endpointing Learner Job.
 *
 * Closes the writer gap for `bogle_users/{uid}/style_profile/current` and
 * `bogle_users/{uid}/style_profile/endpointing` using 7-30 day delayed
 * real-world outcomes (PAHF dual-channel + ID-TAP/Drift bounded updates).
 *
 * Strictly gated by `STYLE_PROFILE_LEARNER` and `PER_CALLER_ENDPOINTING` (both
 * off by default) and fail-closed on `minorHeld`, `activeCrisis`, or unreadable
 * safety guards. Never logs caller PII.
 *
 * @module jobs/nightly-style-learner
 */

import {
  ENDPOINTING_DOC_ID,
  inspectCallerStyleProfile,
  isStyleProfileLearnerOn,
  readCallerSafetyStatus,
  readInteractionPolicyProfile,
  resetCallerStyleProfile,
  STYLE_PROFILE_DOC_ID,
  STYLE_PROFILE_SUBCOLLECTION,
  writeStyleProfile,
} from '../agents/personas/style-profile.js';
import {
  isPerCallerEndpointingOn,
  loadCallerEndpointingPolicy,
  resolveCallerEndpointing,
  type CallerEndpointingOverrides,
} from '../agents/shared/turn-patience.js';
import type { Env } from '../config/env-flag.js';
import {
  applyPolicyLearningStep,
  assertRewardPurity,
  computeDelayedOutcomeReward,
  computePostActionDriftCorrection,
  createNeutralInteractionPolicy,
  DEFAULT_DELAYED_REWARD_WEIGHTS,
  DEFAULT_ENDPOINTING_POLICY,
  ENDPOINTING_BOUNDS,
  evaluatePreActionClarification,
  FORBIDDEN_REWARD_KEYS,
  inspectInteractionPolicy,
  isLearnerWriteBlocked,
  POLICY_DIMENSIONS,
  resetEndpointingPolicy,
  resetInteractionPolicy,
  RewardPurityError,
  runNightlyStyleAdaptation,
  sanitizeEndpointingPolicy,
  updateEndpointingPolicy,
  type AccountSafetyStatus,
  type CircadianOutreachWindow,
  type DelayedOutcomeObservation,
  type DelayedOutcomeRewardResult,
  type DelayedRewardWeights,
  type EndpointingCallSignal,
  type EndpointingPolicy,
  type InspectedDimension,
  type InspectedPolicyView,
  type InteractionPolicyProfile,
  type NightlyAdaptationInput,
  type NightlyAdaptationResult,
  type PahfChannelUpdate,
  type PauseHoldPolicy,
  type PolicyDimension,
  type PolicyUpdateOutcome,
  type PostActionFeedback,
  type PreActionDecision,
  type SafetyBlockResult,
  type StyleProfilePersistencePort,
} from '../intelligence/adaptation/index.js';
import { ERASED_USER_SUBCOLLECTIONS } from '../services/platform/erase-user-record.js';
import { createLogger } from '../utils/safe-logger.js';

const log = createLogger({ module: 'nightly-style-learner' });

export interface NightlyStyleJobOptions {
  readonly firestore?: FirebaseFirestore.Firestore | null;
  readonly env?: Env;
  readonly safetyOverride?: AccountSafetyStatus;
  readonly baseEndThreshold?: number;
  readonly basePauseHold?: PauseHoldPolicy;
}

export interface NightlyStyleJobSummary {
  readonly result: NightlyAdaptationResult;
  readonly preAction: PreActionDecision | null;
  readonly endpointingOverrides: CallerEndpointingOverrides;
  readonly inspected: InspectedPolicyView | null;
}

function isStyleProfileRegisteredForErasure(): boolean {
  return (ERASED_USER_SUBCOLLECTIONS as readonly string[]).includes(STYLE_PROFILE_SUBCOLLECTION);
}

/**
 * Executes one Nightly Dream style-profile and endpointing adaptation pass for a caller.
 * Fail-closed when flags are off, GDPR erasure registration is missing, or safety guards block writes.
 */
export async function runNightlyStyleLearnerForUser(
  userId: string,
  input: NightlyAdaptationInput,
  options: NightlyStyleJobOptions = {}
): Promise<NightlyStyleJobSummary> {
  const env = options.env ?? process.env;
  const baseEnd = options.baseEndThreshold ?? DEFAULT_ENDPOINTING_POLICY.endThreshold;
  const baseHold = options.basePauseHold ?? DEFAULT_ENDPOINTING_POLICY.pauseHold;

  if (!isStyleProfileLearnerOn(env)) {
    return {
      result: {
        status: 'flag_off',
        wrote: false,
        reason: 'style_profile_learner_off',
        profile: null,
      },
      preAction: null,
      endpointingOverrides: resolveCallerEndpointing(baseEnd, baseHold, null, env),
      inspected: null,
    };
  }

  if (!isStyleProfileRegisteredForErasure()) {
    log.error(
      { subcollection: STYLE_PROFILE_SUBCOLLECTION },
      'Style profile missing from GDPR erasure list'
    );
    return {
      result: { status: 'blocked', wrote: false, reason: 'erasure_unregistered', profile: null },
      preAction: null,
      endpointingOverrides: resolveCallerEndpointing(baseEnd, baseHold, null, env),
      inspected: null,
    };
  }

  assertRewardPurity(input.weights ?? DEFAULT_DELAYED_REWARD_WEIGHTS, input.observation);

  const port: StyleProfilePersistencePort = {
    readProfile: async () => readInteractionPolicyProfile(userId, options.firestore),
    readSafetyStatus: async () =>
      options.safetyOverride ?? readCallerSafetyStatus(userId, options.firestore),
    writeProfile: async (profile, writeEndpointing) => {
      const safety =
        options.safetyOverride ?? (await readCallerSafetyStatus(userId, options.firestore));
      const res = await writeStyleProfile(userId, profile, {
        firestore: options.firestore,
        env,
        safety,
        writeEndpointing,
      });
      if (!res.wrote) {
        throw new Error(`Style profile write blocked: ${res.reason}`);
      }
    },
  };

  const result = await runNightlyStyleAdaptation(port, input, env);
  const learnedEndpointing =
    result.profile?.endpointing ??
    (isPerCallerEndpointingOn(env)
      ? await loadCallerEndpointingPolicy(userId, env, options.firestore)
      : null);

  const preAction = result.profile
    ? evaluatePreActionClarification(result.profile.uncertainty, result.profile.callsObserved)
    : null;
  const inspected = result.profile ? inspectInteractionPolicy(result.profile) : null;

  log.info(
    {
      status: result.status,
      wrote: result.wrote,
      reason: result.reason,
      endpointingEnabled: isPerCallerEndpointingOn(env),
      docIds: [STYLE_PROFILE_DOC_ID, ENDPOINTING_DOC_ID],
      dimensionCount: POLICY_DIMENSIONS.length,
      forbiddenKeyCount: FORBIDDEN_REWARD_KEYS.length,
      endMin: ENDPOINTING_BOUNDS.endThreshold[0],
    },
    'Completed nightly style learner pass'
  );

  return {
    result,
    preAction,
    endpointingOverrides: resolveCallerEndpointing(baseEnd, baseHold, learnedEndpointing, env),
    inspected,
  };
}

export {
  applyPolicyLearningStep,
  computeDelayedOutcomeReward,
  computePostActionDriftCorrection,
  createNeutralInteractionPolicy,
  inspectCallerStyleProfile,
  isLearnerWriteBlocked,
  resetCallerStyleProfile,
  resetEndpointingPolicy,
  resetInteractionPolicy,
  RewardPurityError,
  sanitizeEndpointingPolicy,
  updateEndpointingPolicy,
  type AccountSafetyStatus,
  type CircadianOutreachWindow,
  type DelayedOutcomeObservation,
  type DelayedOutcomeRewardResult,
  type DelayedRewardWeights,
  type EndpointingCallSignal,
  type EndpointingPolicy,
  type InspectedDimension,
  type InspectedPolicyView,
  type InteractionPolicyProfile,
  type NightlyAdaptationInput,
  type NightlyAdaptationResult,
  type PahfChannelUpdate,
  type PauseHoldPolicy,
  type PolicyDimension,
  type PolicyUpdateOutcome,
  type PostActionFeedback,
  type PreActionDecision,
  type SafetyBlockResult,
};
