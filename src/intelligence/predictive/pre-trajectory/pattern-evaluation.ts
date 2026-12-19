/**
 * Pattern and generic deviation evaluation for Pre-Trajectory Detection.
 *
 * @module intelligence/predictive/pre-trajectory/pattern-evaluation
 */

import { generateLikelyTriggers, generatePreventiveActions } from './preventive-actions.js';
import {
  isNegativeTrajectory,
  PRE_TRAJECTORY_CONFIG,
  type EmotionalTrajectory,
  type PrecursorObservation,
  type PrecursorPattern,
  type PrecursorSignal,
  type TrajectoryPrediction,
  type UserTrajectoryProfile,
} from './types.js';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

const SIGNAL_TO_TRAJECTORY: Record<PrecursorSignal, EmotionalTrajectory[]> = {
  sleep_pattern_change: ['mood_decline', 'anxiety_spike', 'burnout_cascade'],
  energy_fluctuation: ['mood_decline', 'burnout_cascade', 'overwhelm_building'],
  exercise_drop: ['mood_decline', 'energy_upswing'],
  social_pattern_change: ['withdrawal_pattern', 'connection_deepening'],
  routine_disruption: ['overwhelm_building', 'stability_period'],
  self_care_drop: ['burnout_cascade', 'mood_decline'],
  message_frequency_change: ['withdrawal_pattern', 'anxiety_spike'],
  message_length_change: ['emotional_shift', 'overwhelm_building'],
  emotional_volatility: ['emotional_shift', 'anxiety_spike'],
  valence_shift: ['mood_decline', 'mood_lift'],
  rumination_increase: ['anxiety_spike', 'depression_dip'],
  future_focus_change: ['clarity_emerging', 'depression_dip'],
  self_talk_shift: ['confidence_building', 'depression_dip'],
  topic_shift: ['emotional_shift', 'clarity_emerging'],
  vocabulary_change: ['growth_phase_entry', 'emotional_shift'],
  humor_change: ['mood_decline', 'mood_lift'],
  response_latency: ['overwhelm_building', 'withdrawal_pattern'],
  anniversary_approaching: ['grief_wave', 'emotional_shift'],
  deadline_approaching: ['anxiety_spike', 'overwhelm_building'],
  seasonal_pattern: ['mood_decline', 'mood_lift'],
  relationship_stress: ['mood_decline', 'irritability_surge'],
  work_stress_signals: ['burnout_cascade', 'anxiety_spike'],
  health_concern_signals: ['anxiety_spike', 'mood_decline'],
};

function severityFromProbability(probability: number): TrajectoryPrediction['severity'] {
  if (probability >= 0.8) return 'alert';
  if (probability >= 0.6) return 'warning';
  if (probability >= 0.4) return 'caution';
  return 'watch';
}

function resolveExpectedDuration(
  profile: UserTrajectoryProfile,
  trajectory: EmotionalTrajectory
): TrajectoryPrediction['expectedDuration'] {
  const pastEvents = profile.trajectoryHistory.filter((t) => t.trajectory === trajectory);
  if (pastEvents.length === 0) return 'unknown';

  const avgDuration =
    pastEvents.reduce((sum, event) => sum + event.duration, 0) / pastEvents.length;
  if (avgDuration < 6 * HOUR_MS) return 'hours';
  if (avgDuration < 2 * DAY_MS) return 'days';
  if (avgDuration < 7 * DAY_MS) return 'week';
  return 'weeks';
}

function matchesSignalDirection(
  direction: PrecursorPattern['signals'][number]['direction'],
  deviation: number
): boolean {
  if (direction === 'increase') return deviation > 0;
  if (direction === 'decrease') return deviation < 0;
  return Math.abs(deviation) > 1;
}

function collectActivePrecursors(
  profile: UserTrajectoryProfile,
  pattern: PrecursorPattern,
  now: number
): {
  activePrecursors: TrajectoryPrediction['activePrecursors'];
  weightedSum: number;
  totalWeight: number;
} {
  const horizonMs = PRE_TRAJECTORY_CONFIG.MAX_PREDICTION_HORIZON_HOURS * HOUR_MS;
  const activePrecursors: TrajectoryPrediction['activePrecursors'] = [];
  let weightedSum = 0;
  let totalWeight = 0;

  for (const patternSignal of pattern.signals) {
    const recentObs = profile.recentObservations.filter(
      (o) => o.signal === patternSignal.signal && now - o.timestamp < horizonMs
    );
    if (recentObs.length === 0) continue;

    const latestObs = recentObs[recentObs.length - 1];
    const baseline = profile.baselines.get(patternSignal.signal);
    if (!baseline || !matchesSignalDirection(patternSignal.direction, latestObs.deviation)) {
      continue;
    }

    const weight = patternSignal.weight * patternSignal.reliability;
    const contribution = weight * Math.abs(latestObs.deviation);
    activePrecursors.push({
      signal: patternSignal.signal,
      currentValue: latestObs.value,
      baseline: baseline.mean,
      deviation: latestObs.deviation,
      contribution,
    });
    weightedSum += contribution;
    totalWeight += weight;
  }

  return { activePrecursors, weightedSum, totalWeight };
}

export function evaluatePattern(
  profile: UserTrajectoryProfile,
  trajectory: EmotionalTrajectory,
  pattern: PrecursorPattern
): TrajectoryPrediction | null {
  if (pattern.signals.length === 0) return null;
  const now = Date.now();

  const { activePrecursors, weightedSum, totalWeight } = collectActivePrecursors(
    profile,
    pattern,
    now
  );
  if (activePrecursors.length === 0) return null;

  const baseProb = totalWeight > 0 ? weightedSum / totalWeight : 0;
  const vulnerabilityBonus = profile.vulnerabilities.get(trajectory) ?? 0;
  const probability = Math.min(1, baseProb * 0.7 + vulnerabilityBonus * 0.3);

  const totalReliability = pattern.signals.reduce((sum, s) => sum + s.reliability, 0);
  const avgLeadTime =
    pattern.signals.reduce((sum, s) => sum + s.typicalLeadTime * s.reliability, 0) /
    totalReliability;

  return {
    trajectory,
    probability,
    expectedOnset: new Date(now + avgLeadTime * (1 - probability)),
    expectedDuration: resolveExpectedDuration(profile, trajectory),
    confidence: Math.min(
      0.9,
      0.3 + pattern.observationCount * 0.05 + activePrecursors.length * 0.1
    ),
    activePrecursors,
    likelyTriggers: generateLikelyTriggers(activePrecursors),
    preventiveActions: generatePreventiveActions(trajectory),
    severity: severityFromProbability(probability),
  };
}

function scoreGenericTrajectories(
  recentDeviations: PrecursorObservation[]
): Map<EmotionalTrajectory, number> {
  const trajectoryCounts = new Map<EmotionalTrajectory, number>();

  for (const deviation of recentDeviations) {
    const possibleTrajectories = SIGNAL_TO_TRAJECTORY[deviation.signal];
    const isNegativeDeviation = deviation.deviation < 0;

    for (const traj of possibleTrajectories) {
      const aligned =
        isNegativeDeviation === isNegativeTrajectory(traj) ||
        traj.includes('shift') ||
        traj.includes('phase');
      if (aligned) {
        trajectoryCounts.set(
          traj,
          (trajectoryCounts.get(traj) ?? 0) + Math.abs(deviation.deviation)
        );
      }
    }
  }

  return trajectoryCounts;
}

export function evaluateGenericPatterns(profile: UserTrajectoryProfile): TrajectoryPrediction[] {
  const now = Date.now();
  const recentDeviations = profile.recentObservations.filter(
    (o) =>
      now - o.timestamp < DAY_MS &&
      Math.abs(o.deviation) >= PRE_TRAJECTORY_CONFIG.DEVIATION_THRESHOLD
  );
  if (recentDeviations.length === 0) return [];

  const predictions: TrajectoryPrediction[] = [];
  const trajectoryCounts = scoreGenericTrajectories(recentDeviations);

  for (const [trajectory, count] of trajectoryCounts) {
    if (count < 2) continue;

    const probability = Math.min(0.7, count * 0.2);
    const vulnerability = profile.vulnerabilities.get(trajectory) ?? 0.5;
    const adjustedProbability = probability * 0.7 + vulnerability * 0.3;
    if (adjustedProbability < 0.3) continue;

    const relevant = recentDeviations.filter((d) =>
      SIGNAL_TO_TRAJECTORY[d.signal].includes(trajectory)
    );
    const activePrecursors = relevant.map((d) => ({
      signal: d.signal,
      currentValue: d.value,
      baseline: d.baseline,
      deviation: d.deviation,
      contribution: Math.abs(d.deviation) * 0.3,
    }));

    predictions.push({
      trajectory,
      probability: adjustedProbability,
      expectedOnset: new Date(now + DAY_MS),
      expectedDuration: 'unknown',
      confidence: 0.4,
      activePrecursors,
      likelyTriggers: generateLikelyTriggers(activePrecursors),
      preventiveActions: generatePreventiveActions(trajectory),
      severity: severityFromProbability(adjustedProbability),
    });
  }

  return predictions;
}

export function evaluateGenericTrajectory(
  profile: UserTrajectoryProfile,
  trajectory: EmotionalTrajectory
): TrajectoryPrediction | null {
  const vulnerability = profile.vulnerabilities.get(trajectory) ?? 0.5;
  const now = Date.now();
  const recentDeviations = profile.recentObservations.filter(
    (o) => now - o.timestamp < 2 * DAY_MS && Math.abs(o.deviation) >= 1
  );

  if (recentDeviations.length === 0 && vulnerability < 0.6) return null;

  const probability = vulnerability * 0.5 + (recentDeviations.length > 0 ? 0.3 : 0);

  return {
    trajectory,
    probability,
    expectedOnset: new Date(now + 2 * DAY_MS),
    expectedDuration: 'unknown',
    confidence: 0.3,
    activePrecursors: [],
    likelyTriggers: [],
    preventiveActions: generatePreventiveActions(trajectory),
    severity: probability >= 0.6 ? 'caution' : 'watch',
  };
}
