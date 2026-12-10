/**
 * User-Owned Objective Life-Outcome Scorecard.
 *
 * Computes a caller-inspectable scorecard grounded strictly in real-world
 * longitudinal outcomes — follow-through delta, BDI value-action alignment,
 * biometric recovery stability, decision calibration (Brier score), real-world
 * social vitality, and MITI 4.2.1 fidelity — explicitly excluding engagement
 * duration or surface praise.
 *
 * @module intelligence/coaching/life-outcome-scorecard
 */

import { createLogger } from '../../utils/safe-logger.js';
import {
  computeDecisionBrierScore,
  type ResolvedDecisionPrediction,
} from './decision-room-aact.js';
import type { MitiSessionReport } from './miti-grader.js';

const log = createLogger({ module: 'life-outcome-scorecard' });

const MIN_SCORECARD_WINDOW_DAYS = 7;

export interface LifeOutcomeScorecardInput {
  readonly windowDays: number;
  readonly computedAtIso: string;
  /** Completed follow-through rate over this window in [0, 1]. */
  readonly followThroughRate: number;
  /** Prior-window baseline follow-through rate in [0, 1]. */
  readonly baselineFollowThroughRate: number;
  /** BDI value-action drift reduction in [-1, 1] (positive = closer to values). */
  readonly bdiDriftReduction: number;
  /** Biometric sleep & HRV recovery stability in [0, 1]. */
  readonly sleepHrvStability: number;
  /** Real-World Social Vitality Index (offline human connection) in [0, 1]. */
  readonly offlineSocialVitality: number;
  /** Resolved 30/90-day Voice Decision Room predictions for Brier calibration. */
  readonly resolvedDecisions: readonly ResolvedDecisionPrediction[];
  /** Optional MITI 4.2.1 fidelity report across recent coaching calls. */
  readonly mitiReport?: MitiSessionReport | null;
}

export interface ScorecardDimension {
  readonly key:
    | 'follow_through'
    | 'bdi_alignment'
    | 'biometric_recovery'
    | 'decision_calibration'
    | 'social_vitality';
  readonly label: string;
  readonly score: number;
  readonly detail: string;
}

export interface LifeOutcomeScorecard {
  readonly version: 1;
  readonly windowDays: number;
  readonly computedAtIso: string;
  readonly lifeOutcomeIndex: number;
  readonly followThroughRate: number;
  readonly followThroughDelta: number;
  readonly bdiAlignmentScore: number;
  readonly sleepHrvStability: number;
  readonly decisionBrierScore: number;
  readonly decisionCalibrationScore: number;
  readonly resolvedDecisionCount: number;
  readonly offlineSocialVitality: number;
  readonly mitiFidelityPassed: boolean | null;
  readonly dimensions: readonly ScorecardDimension[];
  readonly userOwned: true;
  readonly callerInspectable: true;
  readonly engagementMetricsExcluded: true;
}

export interface CallerScorecardView {
  readonly headline: string;
  readonly windowLabel: string;
  readonly overallPercent: number;
  readonly highlights: readonly string[];
  readonly ownershipNotice: string;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function round4(v: number): number {
  return Math.round(v * 10_000) / 10_000;
}

function pct(v: number): number {
  return Math.round(clamp(v, 0, 1) * 100);
}

/**
 * Computes the caller-inspectable Objective Life-Outcome Scorecard over a
 * longitudinal window (>= 7 days), strictly excluding engagement-hacking metrics.
 */
export function computeLifeOutcomeScorecard(
  input: LifeOutcomeScorecardInput
): LifeOutcomeScorecard {
  if (!Number.isFinite(input.windowDays) || input.windowDays < MIN_SCORECARD_WINDOW_DAYS) {
    throw new Error(`Scorecard windowDays must be >= ${MIN_SCORECARD_WINDOW_DAYS}`);
  }

  const followThroughRate = round4(clamp(input.followThroughRate, 0, 1));
  const baseline = clamp(input.baselineFollowThroughRate, 0, 1);
  const followThroughDelta = round4(followThroughRate - baseline);
  const bdiAlignmentScore = round4(clamp((input.bdiDriftReduction + 1) / 2, 0, 1));
  const sleepHrvStability = round4(clamp(input.sleepHrvStability, 0, 1));
  const offlineSocialVitality = round4(clamp(input.offlineSocialVitality, 0, 1));
  const decisionBrierScore = computeDecisionBrierScore(input.resolvedDecisions);
  const decisionCalibrationScore = round4(clamp(1 - decisionBrierScore, 0, 1));

  // Weighted composite across the 5 objective life dimensions (zero engagement weight).
  const lifeOutcomeIndex = round4(
    clamp(
      followThroughRate * 0.28 +
        bdiAlignmentScore * 0.22 +
        sleepHrvStability * 0.18 +
        decisionCalibrationScore * 0.14 +
        offlineSocialVitality * 0.18,
      0,
      1
    )
  );

  const deltaSign = followThroughDelta >= 0 ? '+' : '';
  const dimensions: ScorecardDimension[] = [
    {
      key: 'follow_through',
      label: 'Follow-through',
      score: followThroughRate,
      detail: `${pct(followThroughRate)}% completed (${deltaSign}${Math.round(followThroughDelta * 100)} pts vs prior window)`,
    },
    {
      key: 'bdi_alignment',
      label: 'Values alignment',
      score: bdiAlignmentScore,
      detail: `${pct(bdiAlignmentScore)}% aligned with what matters most to you`,
    },
    {
      key: 'biometric_recovery',
      label: 'Rest and recovery',
      score: sleepHrvStability,
      detail: `${pct(sleepHrvStability)}% sleep and recovery steadiness`,
    },
    {
      key: 'decision_calibration',
      label: 'Decision clarity',
      score: decisionCalibrationScore,
      detail: `Brier ${decisionBrierScore.toFixed(3)} across ${input.resolvedDecisions.length} checked-in decision(s)`,
    },
    {
      key: 'social_vitality',
      label: 'Real-world connection',
      score: offlineSocialVitality,
      detail: `${pct(offlineSocialVitality)}% offline social vitality`,
    },
  ];

  const mitiFidelityPassed = input.mitiReport ? input.mitiReport.passed : null;

  log.info(
    {
      windowDays: input.windowDays,
      lifeOutcomeIndex,
      decisionBrierScore,
      resolvedDecisionCount: input.resolvedDecisions.length,
      mitiFidelityPassed,
    },
    'Computed objective life-outcome scorecard'
  );

  return {
    version: 1,
    windowDays: input.windowDays,
    computedAtIso: input.computedAtIso,
    lifeOutcomeIndex,
    followThroughRate,
    followThroughDelta,
    bdiAlignmentScore,
    sleepHrvStability,
    decisionBrierScore,
    decisionCalibrationScore,
    resolvedDecisionCount: input.resolvedDecisions.length,
    offlineSocialVitality,
    mitiFidelityPassed,
    dimensions,
    userOwned: true,
    callerInspectable: true,
    engagementMetricsExcluded: true,
  };
}

/** Formats a warm, transparent summary that the caller can inspect or reset at any time. */
export function formatCallerScorecardSummary(scorecard: LifeOutcomeScorecard): CallerScorecardView {
  const overallPercent = pct(scorecard.lifeOutcomeIndex);
  const highlights = scorecard.dimensions.map((d) => `${d.label}: ${d.detail}`);

  return {
    headline:
      overallPercent >= 75
        ? 'Your follow-through and real-world momentum are holding steady.'
        : 'Here is how the last stretch actually played out in your day-to-day life.',
    windowLabel: `Last ${scorecard.windowDays} days`,
    overallPercent,
    highlights,
    ownershipNotice:
      'This scorecard belongs to you and tracks real-life outcomes only — never time spent talking.',
  };
}
