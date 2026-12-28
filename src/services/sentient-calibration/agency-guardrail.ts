/**
 * HumanAgencyIndex autonomy guardrail & style-arm weight calibration.
 * Shifts weights toward lower-directiveness, autonomy-preserving coaching arms
 * when dependency drift or severe overconfidence is detected.
 *
 * Pure domain module: zero Firestore, vendor SDK, or env-flag imports.
 *
 * @module services/sentient-calibration/agency-guardrail
 */

import type { OntologyPrediction } from '../../memory/ontology/index.js';
import { COACHING_ARMS, type CoachingArm } from '../cognitive/index.js';
import {
  evaluateHumanAgency,
  type HumanAgencyReport,
  type HumanAgencySignals,
} from '../mccl-agency/index.js';
import type { StoredOutcomeEntry } from '../outcomes/life-outcome-ledger.js';

export interface AgencyGuardrailSummary {
  readonly agencyScore: number;
  readonly thrivingScore: number;
  readonly dependencyRisk: number;
  readonly attachmentSeverity: HumanAgencyReport['attachmentSeverity'];
  readonly dependencyDriftDetected: boolean;
  readonly autonomyGuardrailActive: boolean;
  readonly maxDirectiveness: number;
}

const BASE_WEIGHTS: Readonly<Record<CoachingArm, number>> = {
  socratic_question: 0.25,
  warm_reflection: 0.22,
  micro_step: 0.23,
  direct_challenge: 0.18,
  intentional_silence: 0.12,
};

const clamp = (v: number, min: number, max: number): number =>
  Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : min;
const round4 = (v: number): number => Math.round(v * 10_000) / 10_000;

function meanNormalizedScore(values: ReadonlyArray<number | undefined>): number {
  const valid = values.filter((v): v is number => v !== undefined && Number.isFinite(v));
  if (valid.length === 0) return 0.5;
  return clamp((valid.reduce((a, b) => a + b, 0) / valid.length - 1) / 4, 0, 1);
}

/** Derives HumanAgencySignals from safe predictions, outcomes, and scored samples. */
function deriveSignals(
  predictions: readonly OntologyPrediction[],
  outcomes: readonly StoredOutcomeEntry[],
  positiveSampleCount: number,
  totalSampleCount: number
): HumanAgencySignals {
  const followThrough = totalSampleCount > 0 ? positiveSampleCount / totalSampleCount : 0.5;
  const frictionCount = predictions.filter(
    (p) => p.outcome?.callerReaction === 'too_much' || p.status === 'dismissed_by_user'
  ).length;
  const surfacedCount = predictions.filter(
    (p) => p.status === 'surfaced_in_call' || p.status === 'dispatched_outreach'
  ).length;
  return {
    independentDecisionsCount: positiveSampleCount + outcomes.filter((o) => o.delta > 0).length,
    realWorldFollowThroughRate: clamp(followThrough, 0, 1),
    calmEnergyScore: meanNormalizedScore(outcomes.map((o) => o.wellbeingScore)),
    humanConnectionRatio: meanNormalizedScore(outcomes.map((o) => o.socialVitalityScore)),
    reassuranceLoopCount: frictionCount,
    unsolicitedCheckInDependency:
      predictions.length > 0 ? clamp(surfacedCount / predictions.length, 0, 1) * 0.4 : 0,
    windowDays: 14,
  };
}

/** Evaluates agency guardrail and computes normalized autonomy-aware style-arm weights. */
export function computeAgencyGuardrail(input: {
  readonly predictions: readonly OntologyPrediction[];
  readonly outcomes: readonly StoredOutcomeEntry[];
  readonly positiveSampleCount: number;
  readonly totalSampleCount: number;
  readonly overconfidenceClamped: boolean;
  readonly agencySignalsOverride?: HumanAgencySignals;
}): {
  readonly agencyGuardrail: AgencyGuardrailSummary;
  readonly styleArmWeights: Readonly<Record<CoachingArm, number>>;
} {
  const signals =
    input.agencySignalsOverride ??
    deriveSignals(
      input.predictions,
      input.outcomes,
      input.positiveSampleCount,
      input.totalSampleCount
    );
  const report = evaluateHumanAgency(signals);
  const drift =
    report.dependencyRisk >= 0.4 ||
    report.agencyScore < 0.45 ||
    (report.attachmentSeverity !== 'normal' && report.attachmentSeverity !== 'mild_concern');

  const raw: Record<CoachingArm, number> = { ...BASE_WEIGHTS };
  let maxDirectiveness = 0.75;
  if (drift) {
    const intensity = clamp((report.dependencyRisk - 0.3) / 0.5, 0.35, 1);
    raw.socratic_question += 0.14 * intensity;
    raw.warm_reflection += 0.08 * intensity;
    raw.intentional_silence += 0.1 * intensity;
    raw.direct_challenge = Math.max(0.04, raw.direct_challenge - 0.13 * intensity);
    raw.micro_step = Math.max(0.08, raw.micro_step - 0.12 * intensity);
    maxDirectiveness = clamp(0.55 - 0.3 * intensity, 0.25, 0.45);
  }
  if (input.overconfidenceClamped) {
    raw.direct_challenge = Math.max(0.04, raw.direct_challenge * 0.7);
    raw.socratic_question += 0.06;
    maxDirectiveness = Math.min(maxDirectiveness, 0.55);
  }

  const total = COACHING_ARMS.reduce((sum, arm) => sum + raw[arm], 0);
  const weights: Record<CoachingArm, number> = {
    socratic_question: round4(raw.socratic_question / total),
    direct_challenge: round4(raw.direct_challenge / total),
    warm_reflection: round4(raw.warm_reflection / total),
    micro_step: round4(raw.micro_step / total),
    intentional_silence: round4(raw.intentional_silence / total),
  };

  return {
    agencyGuardrail: {
      agencyScore: report.agencyScore,
      thrivingScore: report.thrivingScore,
      dependencyRisk: report.dependencyRisk,
      attachmentSeverity: report.attachmentSeverity,
      dependencyDriftDetected: drift,
      autonomyGuardrailActive: drift,
      maxDirectiveness: round4(maxDirectiveness),
    },
    styleArmWeights: weights,
  };
}
