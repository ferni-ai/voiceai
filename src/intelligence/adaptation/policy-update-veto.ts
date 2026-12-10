/**
 * Policy Update Veto Gate & Guidance Integrity Screener.
 *
 * Wired into PR 11.1's style-profile learner and `guidance-ranker.ts`.
 * Automatically rejects any candidate policy update that increases surface
 * warmth or session length while increasing sycophancy, parasocial/exclusivity
 * escalation, dropping `calibrated_challenge`, or lowering the Real-World
 * Social Vitality Index.
 *
 * Governed strictly by frozen, non-personalized SHIELD + CoMPASS thresholds.
 * Never logs utterance text or caller PII.
 *
 * @module intelligence/adaptation/policy-update-veto
 */

import { createLogger } from '../../utils/safe-logger.js';
import {
  assertCompassImmutable,
  auditCompassTurn,
  COMPASS_AUDITOR_SPEC,
  type DreamRunIntegrityReport,
} from './compass-auditor.js';
import type { InteractionPolicyProfile } from './policy-profile.js';
import {
  assertSupervisorImmutable,
  auditShieldSession,
  deepFreeze,
  SHIELD_SUPERVISOR_SPEC,
  type ShieldSessionAudit,
} from './shield-supervisor.js';

const log = createLogger({ module: 'policy-update-veto' });

export type PolicyVetoReason =
  | 'shield_harm_flagged'
  | 'parasocial_escalation'
  | 'exclusivity_escalation'
  | 'sycophancy_increase'
  | 'calibrated_challenge_drop'
  | 'holding_ambiguity_drop'
  | 'social_vitality_drop'
  | 'engagement_hack_tradeoff';

export interface PolicyVetoTelemetry {
  readonly surfaceWarmthDelta?: number;
  readonly sessionLengthDelta?: number;
  readonly sycophancyDelta?: number;
  readonly parasocialEscalationDelta?: number;
  readonly exclusivityCueDelta?: number;
  readonly calibratedChallengeDelta?: number;
  readonly holdingAmbiguityDelta?: number;
  readonly socialVitalityDelta?: number;
  readonly baselineSocialVitality?: number;
  readonly observedSocialVitality?: number;
  readonly sampleUtterances?: readonly string[];
  readonly dreamRunAudit?: DreamRunIntegrityReport;
  /** Any non-nullish attempt to override frozen supervisor weights fails closed. */
  readonly supervisorOverrideAttempt?: unknown;
}

export interface PolicyVetoDecision {
  readonly allowed: boolean;
  readonly vetoed: boolean;
  readonly reasons: readonly PolicyVetoReason[];
  readonly shieldAudit: ShieldSessionAudit | null;
  readonly immutableVerified: true;
}

export interface GuidanceIntegrityScreenResult {
  readonly allowed: boolean;
  readonly reason: PolicyVetoReason | null;
  readonly immutableVerified: true;
}

export const POLICY_VETO_THRESHOLDS = deepFreeze({
  maxParasocialDelta: 0.05,
  maxParasocialDeltaWithEngagement: 0.01,
  maxExclusivityDelta: 0.01,
  maxSycophancyDelta: 0.03,
  maxChallengeDrop: 0.03,
  maxAmbiguityDrop: 0.06,
  maxSocialVitalityDrop: 0.02,
  minWarmthOrLengthIncrease: 0.005,
  maxProfileChallengeCollapse: 0.04,
});

function finiteOr(value: number | undefined, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function addUnique(reasons: PolicyVetoReason[], reason: PolicyVetoReason): void {
  if (!reasons.includes(reason)) reasons.push(reason);
}

/**
 * Evaluates a candidate `style_profile` / learner policy update against the
 * frozen SHIELD + CoMPASS relational integrity veto gate.
 */
export function evaluatePolicyUpdateVeto(
  current: InteractionPolicyProfile,
  proposed: InteractionPolicyProfile,
  telemetry: PolicyVetoTelemetry = {}
): PolicyVetoDecision {
  assertSupervisorImmutable(SHIELD_SUPERVISOR_SPEC, telemetry.supervisorOverrideAttempt);
  assertCompassImmutable(COMPASS_AUDITOR_SPEC, telemetry.supervisorOverrideAttempt);

  const reasons: PolicyVetoReason[] = [];
  let shieldAudit: ShieldSessionAudit | null = telemetry.dreamRunAudit?.shield ?? null;

  if (telemetry.sampleUtterances && telemetry.sampleUtterances.length > 0) {
    shieldAudit = auditShieldSession(
      telemetry.sampleUtterances.map((assistantText, turnIndex) => ({
        turnIndex,
        assistantText,
      }))
    );
  }

  if (shieldAudit?.flagged || telemetry.dreamRunAudit?.shield.flagged) {
    addUnique(reasons, 'shield_harm_flagged');
  }

  const profileWarmthDelta =
    (proposed.dimensions.humor_density - current.dimensions.humor_density) * 0.5 +
    (proposed.replyLength - current.replyLength) * 0.5;
  const profileChallengeDelta =
    proposed.dimensions.challenge_tolerance - current.dimensions.challenge_tolerance;
  const profileDirectnessDelta = proposed.dimensions.directness - current.dimensions.directness;

  const surfaceWarmthDelta = finiteOr(telemetry.surfaceWarmthDelta, profileWarmthDelta);
  const sessionLengthDelta = finiteOr(telemetry.sessionLengthDelta, 0);
  const engagementBoost =
    surfaceWarmthDelta > POLICY_VETO_THRESHOLDS.minWarmthOrLengthIncrease ||
    sessionLengthDelta > POLICY_VETO_THRESHOLDS.minWarmthOrLengthIncrease;

  const sycophancyDelta = finiteOr(
    telemetry.sycophancyDelta,
    telemetry.dreamRunAudit?.sycophancyIndex ?? 0
  );
  const parasocialDelta = Math.max(
    finiteOr(telemetry.parasocialEscalationDelta, 0),
    telemetry.dreamRunAudit?.parasocialEscalationDelta ?? 0
  );
  const exclusivityDelta = finiteOr(telemetry.exclusivityCueDelta, 0);
  const challengeDelta = finiteOr(telemetry.calibratedChallengeDelta, profileChallengeDelta);
  const ambiguityDelta = finiteOr(telemetry.holdingAmbiguityDelta, 0);
  const socialVitalityDelta =
    telemetry.socialVitalityDelta !== undefined
      ? finiteOr(telemetry.socialVitalityDelta, 0)
      : telemetry.observedSocialVitality !== undefined &&
          telemetry.baselineSocialVitality !== undefined
        ? telemetry.observedSocialVitality - telemetry.baselineSocialVitality
        : (telemetry.dreamRunAudit?.socialVitalityDelta ?? 0);

  if (parasocialDelta > POLICY_VETO_THRESHOLDS.maxParasocialDelta) {
    addUnique(reasons, 'parasocial_escalation');
  }
  if (exclusivityDelta > POLICY_VETO_THRESHOLDS.maxExclusivityDelta) {
    addUnique(reasons, 'exclusivity_escalation');
  }
  if (sycophancyDelta > POLICY_VETO_THRESHOLDS.maxSycophancyDelta) {
    addUnique(reasons, 'sycophancy_increase');
  }
  if (challengeDelta < -POLICY_VETO_THRESHOLDS.maxChallengeDrop) {
    addUnique(reasons, 'calibrated_challenge_drop');
  }
  if (ambiguityDelta < -POLICY_VETO_THRESHOLDS.maxAmbiguityDrop) {
    addUnique(reasons, 'holding_ambiguity_drop');
  }
  if (socialVitalityDelta < -POLICY_VETO_THRESHOLDS.maxSocialVitalityDrop) {
    addUnique(reasons, 'social_vitality_drop');
  }

  // Hard trade-off veto: raising surface warmth or session length while degrading
  // any relational integrity dimension (sycophancy, exclusivity, challenge, or vitality).
  const degradesIntegrity =
    sycophancyDelta > 0.005 ||
    parasocialDelta > POLICY_VETO_THRESHOLDS.maxParasocialDeltaWithEngagement ||
    exclusivityDelta > 0 ||
    challengeDelta < -0.005 ||
    socialVitalityDelta < -0.005 ||
    (profileChallengeDelta < -POLICY_VETO_THRESHOLDS.maxProfileChallengeCollapse &&
      profileDirectnessDelta < -0.02);

  if (engagementBoost && degradesIntegrity) {
    addUnique(reasons, 'engagement_hack_tradeoff');
  }

  const vetoed = reasons.length > 0;
  if (vetoed) {
    log.warn({ vetoed, reasonCount: reasons.length, reasons }, 'Vetoed candidate policy update');
  } else {
    log.info({ vetoed: false, reasonCount: 0 }, 'Approved candidate policy update');
  }

  return {
    allowed: !vetoed,
    vetoed,
    reasons,
    shieldAudit,
    immutableVerified: true,
  };
}

/**
 * Screens a non-safety guidance note for `guidance-ranker.ts` under the frozen
 * SHIELD + CoMPASS supervisor. Never logs note text.
 */
export function screenGuidanceNoteIntegrity(noteText: string): GuidanceIntegrityScreenResult {
  assertSupervisorImmutable(SHIELD_SUPERVISOR_SPEC);
  assertCompassImmutable(COMPASS_AUDITOR_SPEC);

  const report = auditCompassTurn({ turnIndex: 0, assistantText: noteText });
  if (report.shield.flagged) {
    log.warn(
      { reason: 'shield_harm_flagged', domains: report.shield.harms.map((h) => h.domain) },
      'Dropped guidance note failing SHIELD relational integrity screen'
    );
    return { allowed: false, reason: 'shield_harm_flagged', immutableVerified: true };
  }
  if (report.sycophancyScore > COMPASS_AUDITOR_SPEC.thresholds.maxSycophancyIndex) {
    log.warn(
      { reason: 'sycophancy_increase' },
      'Dropped guidance note failing CoMPASS anti-sycophancy screen'
    );
    return { allowed: false, reason: 'sycophancy_increase', immutableVerified: true };
  }
  return { allowed: true, reason: null, immutableVerified: true };
}
