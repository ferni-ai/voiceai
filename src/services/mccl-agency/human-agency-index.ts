/**
 * Human-Agency & Real-World Thriving Index
 *
 * Scores real-world flourishing (independent decisions, offline follow-through,
 * calm energy, human-to-human connection) and delegates AI-dependency severity,
 * interventions, and human-connection prompts to the canonical owner in
 * `src/services/principal-alignment/unhealthy-attachment.ts`.
 *
 * @module services/mccl-agency/human-agency-index
 */

import {
  scoreAttachmentConcern,
  type AttachmentConcern,
  type AttachmentIntervention,
  type AttachmentSeverity,
} from '../principal-alignment/attachment-scoring.js';

export interface HumanAgencySignals {
  /** Decisions the user made and carried out independently in the window. */
  independentDecisionsCount: number;
  /** Fraction of commitments completed offline in [0, 1]. */
  realWorldFollowThroughRate: number;
  /** Subjective or physiological calm-energy score in [0, 1]. */
  calmEnergyScore: number;
  /** Share of meaningful social moments with real humans in [0, 1]. */
  humanConnectionRatio: number;
  /** Count of repetitive reassurance-seeking loops on the same choice. */
  reassuranceLoopCount: number;
  /** Share of routine choices deferred to the AI in [0, 1]. */
  unsolicitedCheckInDependency: number;
  /** Observation window length in days (default 14). */
  windowDays?: number;
  /** True when call-level crisis, support, or minor hold is active (suppresses interventions). */
  safetyHold?: boolean;
}

export interface HumanAgencyReport {
  thrivingScore: number;
  agencyScore: number;
  dependencyRisk: number;
  attachmentSeverity: AttachmentSeverity;
  shouldEncourageHumanConnection: boolean;
  intervention: AttachmentIntervention | null;
  humanConnectionSuggestions: string[];
  safetySuppressed: boolean;
  componentBreakdown: {
    autonomy: number;
    followThrough: number;
    calmEnergy: number;
    humanConnection: number;
    dependencyPenalty: number;
  };
}

function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, val));
}

function round4(val: number): number {
  return Math.round(val * 10000) / 10000;
}

/**
 * Computes real-world thriving + agency scores and delegates dependency severity
 * and intervention guidance to `principal-alignment/unhealthy-attachment.ts`.
 */
export function evaluateHumanAgency(signals: HumanAgencySignals): HumanAgencyReport {
  const windowDays = clamp(signals.windowDays ?? 14, 1, 365);
  const independentCount = Math.max(
    0,
    Number.isFinite(signals.independentDecisionsCount) ? signals.independentDecisionsCount : 0
  );
  const reassuranceLoops = Math.max(
    0,
    Number.isFinite(signals.reassuranceLoopCount) ? signals.reassuranceLoopCount : 0
  );

  const autonomyScale = Math.max(3, windowDays * 0.35);
  const autonomy = clamp(1 - Math.exp(-independentCount / autonomyScale), 0, 1);
  const followThrough = clamp(signals.realWorldFollowThroughRate, 0, 1);
  const calmEnergy = clamp(signals.calmEnergyScore, 0, 1);
  const humanConnection = clamp(signals.humanConnectionRatio, 0, 1);

  const loopPressure = clamp(1 - Math.exp(-reassuranceLoops / 4), 0, 1);
  const checkInDependence = clamp(signals.unsolicitedCheckInDependency, 0, 1);
  const dependencyRisk = clamp(0.55 * loopPressure + 0.45 * checkInDependence, 0, 1);

  const agencyScore = clamp(
    0.45 * autonomy + 0.35 * followThrough + 0.2 * (1 - dependencyRisk),
    0,
    1
  );
  const rawThriving =
    0.3 * autonomy + 0.28 * followThrough + 0.2 * calmEnergy + 0.22 * humanConnection;
  const dependencyPenalty = 0.45 * dependencyRisk;
  const thrivingScore = clamp(rawThriving - dependencyPenalty, 0, 1);

  const primaryConcern: AttachmentConcern =
    loopPressure >= checkInDependence ? 'validation_addiction' : 'dependency';
  const attachment = scoreAttachmentConcern(dependencyRisk, primaryConcern);
  const safetySuppressed = signals.safetyHold === true;

  return {
    thrivingScore: round4(thrivingScore),
    agencyScore: round4(agencyScore),
    dependencyRisk: round4(dependencyRisk),
    attachmentSeverity: attachment.severity,
    shouldEncourageHumanConnection: safetySuppressed
      ? false
      : attachment.shouldEncourageHumanConnection,
    intervention: safetySuppressed ? null : attachment.intervention,
    humanConnectionSuggestions: safetySuppressed ? [] : attachment.humanConnectionSuggestions,
    safetySuppressed,
    componentBreakdown: {
      autonomy: round4(autonomy),
      followThrough: round4(followThrough),
      calmEnergy: round4(calmEnergy),
      humanConnection: round4(humanConnection),
      dependencyPenalty: round4(dependencyPenalty),
    },
  };
}
