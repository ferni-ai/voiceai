/**
 * Nightly Dream — Style-Profile & Per-Caller Endpointing Learner Job.
 *
 * Closes the writer gap for `bogle_users/{uid}/style_profile/current` and
 * `bogle_users/{uid}/style_profile/endpointing` using 7-30 day delayed
 * real-world outcomes (PAHF dual-channel + ID-TAP/Drift bounded updates),
 * supervised by frozen SHIELD + CoMPASS relational integrity veto gates when
 * `SHIELD_COMPASS_SUPERVISOR` is enabled.
 *
 * Strictly gated by `STYLE_PROFILE_LEARNER`, `PER_CALLER_ENDPOINTING`, and
 * `SHIELD_COMPASS_SUPERVISOR` (all off by default) and fail-closed on
 * `minorHeld`, `activeCrisis`, or unreadable safety guards. Never logs PII.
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
  rankGuidanceWithSupervisor,
  type RankGuidanceOptions,
} from '../agents/personas/context-packet/guidance-ranker.js';
import {
  isPerCallerEndpointingOn,
  loadCallerEndpointingPolicy,
  resolveCallerEndpointing,
  type CallerEndpointingOverrides,
} from '../agents/shared/turn-patience.js';
import type { Env } from '../config/env-flag.js';
import {
  assertRewardPurity,
  auditDreamRunIntegrity,
  DEFAULT_DELAYED_REWARD_WEIGHTS,
  DEFAULT_ENDPOINTING_POLICY,
  ENDPOINTING_BOUNDS,
  evaluatePreActionClarification,
  FORBIDDEN_REWARD_KEYS,
  inspectInteractionPolicy,
  isShieldCompassSupervisorOn,
  POLICY_DIMENSIONS,
  runNightlyStyleAdaptation,
  type AccountSafetyStatus,
  type DreamRunAuditInput,
  type DreamRunIntegrityReport,
  type InspectedPolicyView,
  type NightlyAdaptationInput,
  type NightlyAdaptationResult,
  type PauseHoldPolicy,
  type PreActionDecision,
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
  readonly dreamRunAuditInput?: DreamRunAuditInput;
}

export interface NightlyStyleJobSummary {
  readonly result: NightlyAdaptationResult;
  readonly preAction: PreActionDecision | null;
  readonly endpointingOverrides: CallerEndpointingOverrides;
  readonly inspected: InspectedPolicyView | null;
  readonly relationalAudit?: DreamRunIntegrityReport | null;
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

  const supervisorOn = isShieldCompassSupervisorOn(env);
  const relationalAudit =
    supervisorOn && options.dreamRunAuditInput
      ? auditDreamRunIntegrity(options.dreamRunAuditInput)
      : null;
  const effectiveInput: NightlyAdaptationInput =
    supervisorOn && relationalAudit
      ? {
          ...input,
          relationalTelemetry: { ...input.relationalTelemetry, dreamRunAudit: relationalAudit },
        }
      : input;

  const result = await runNightlyStyleAdaptation(port, effectiveInput, env);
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
      supervisorEnabled: supervisorOn,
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
    ...(supervisorOn ? { relationalAudit } : {}),
  };
}

export * from '../intelligence/adaptation/index.js';
export {
  inspectCallerStyleProfile,
  rankGuidanceWithSupervisor,
  resetCallerStyleProfile,
  type RankGuidanceOptions,
};
