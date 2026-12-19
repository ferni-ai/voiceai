/**
 * Shared types for the Closed-Loop Sentient Continuity & Outcome Calibration Engine.
 *
 * @module services/sentient-loop/sentient-types
 */

import type { Env } from '../../config/env-flag.js';
import type { BackgroundHoldReader } from '../../utils/minor-care-background-hold.js';
import type { CoachingStyleArm } from '../cognitive-loop/index.js';
import type { AllianceTurnSignal, EpistemicCheckInput } from '../epistemic-repair/index.js';
import type { HumanAgencySignals } from '../mccl-agency/index.js';
import type { ProsodyAffectInput } from '../prosody-affect/index.js';
import type { DomainCalibrationMetrics, EpistemicPosture } from './brier-calibration.js';

export type CrisisReadDb = Pick<FirebaseFirestore.Firestore, 'collection'>;

export interface ResolvedOutcomeRecord {
  readonly predictedProb: number;
  readonly realizedOutcome: 0 | 1;
  readonly styleArm: CoachingStyleArm;
  readonly domain: string;
  readonly realizedUplift?: number;
  readonly dependencyDrift?: number;
}

export interface SentientCalibrationSnapshot {
  readonly schemaVersion: 1;
  readonly updatedAtIso: string;
  readonly totalOutcomes: number;
  readonly overall: DomainCalibrationMetrics;
  readonly domains: Record<string, DomainCalibrationMetrics>;
  readonly styleWeights: Record<CoachingStyleArm, number>;
  readonly downweightedArms: readonly CoachingStyleArm[];
  readonly dependencyDriftDetected: boolean;
}

export interface CalibratePolicyOptions {
  readonly priorSnapshot?: SentientCalibrationSnapshot | null;
  readonly nowIso?: string;
  readonly minSamples?: number;
  readonly maxWindowSize?: number;
}

export interface SentientTurnInput {
  readonly domain?: string;
  readonly rawConfidence?: number;
  readonly calibrationSnapshot?: SentientCalibrationSnapshot | null;
  readonly epistemicCheck?: EpistemicCheckInput;
  readonly allianceSignal?: AllianceTurnSignal;
  readonly prosody?: ProsodyAffectInput;
  readonly agencySignals?: HumanAgencySignals;
  readonly userId?: string;
  readonly db?: CrisisReadDb | null;
  readonly backgroundHoldReader?: BackgroundHoldReader;
  readonly safetyHold?: boolean;
  readonly now?: Date;
  readonly env?: Env;
}

export type SentientTurnDirectiveResult =
  | {
      readonly suppressed: true;
      readonly reason: 'crisis_or_minor_hold';
      readonly directive: null;
      readonly estimatedTokens: 0;
    }
  | {
      readonly suppressed: false;
      readonly reason: null;
      readonly directive: string;
      readonly estimatedTokens: number;
      readonly domain: string;
      readonly epistemicPosture: EpistemicPosture;
      readonly effectiveConfidence: number;
      readonly selectedStyleArm: CoachingStyleArm;
      readonly downweightedArms: readonly CoachingStyleArm[];
      readonly ruptureRepairActive: boolean;
      readonly sycophancyBlocked: boolean;
      readonly agencyFramingElevated: boolean;
    };
