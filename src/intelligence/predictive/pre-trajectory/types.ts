/**
 * Shared types and configuration for Pre-Trajectory Detection.
 *
 * @module intelligence/predictive/pre-trajectory/types
 */

/** Emotional trajectories we can predict */
export type EmotionalTrajectory =
  // Negative trajectories
  | 'mood_decline'
  | 'anxiety_spike'
  | 'overwhelm_building'
  | 'depression_dip'
  | 'irritability_surge'
  | 'withdrawal_pattern'
  | 'burnout_cascade'
  | 'grief_wave'
  // Positive trajectories
  | 'mood_lift'
  | 'motivation_surge'
  | 'confidence_building'
  | 'connection_deepening'
  | 'clarity_emerging'
  | 'energy_upswing'
  // Transitions
  | 'emotional_shift'
  | 'stability_period'
  | 'growth_phase_entry'
  | 'rest_phase_entry';

/** Precursor signals we track */
export type PrecursorSignal =
  // Behavioral precursors
  | 'sleep_pattern_change'
  | 'energy_fluctuation'
  | 'exercise_drop'
  | 'social_pattern_change'
  | 'routine_disruption'
  | 'self_care_drop'
  // Communication precursors
  | 'message_frequency_change'
  | 'message_length_change'
  | 'topic_shift'
  | 'vocabulary_change'
  | 'humor_change'
  | 'response_latency'
  // Emotional precursors
  | 'emotional_volatility'
  | 'valence_shift'
  | 'rumination_increase'
  | 'future_focus_change'
  | 'self_talk_shift'
  // Contextual precursors
  | 'anniversary_approaching'
  | 'deadline_approaching'
  | 'seasonal_pattern'
  | 'relationship_stress'
  | 'work_stress_signals'
  | 'health_concern_signals';

/** A single precursor observation */
export interface PrecursorObservation {
  signal: PrecursorSignal;
  value: number;
  baseline: number;
  deviation: number;
  timestamp: number;
  confidence: number;
  source: string;
}

/** A learned precursor pattern */
export interface PrecursorPattern {
  trajectory: EmotionalTrajectory;
  signals: Array<{
    signal: PrecursorSignal;
    direction: 'increase' | 'decrease' | 'volatility';
    typicalLeadTime: number;
    reliability: number;
    weight: number;
  }>;
  accuracy: number;
  observationCount: number;
}

/** Trajectory prediction */
export interface TrajectoryPrediction {
  trajectory: EmotionalTrajectory;
  probability: number;
  expectedOnset: Date;
  expectedDuration: 'hours' | 'days' | 'week' | 'weeks' | 'unknown';
  confidence: number;
  activePrecursors: Array<{
    signal: PrecursorSignal;
    currentValue: number;
    baseline: number;
    deviation: number;
    contribution: number;
  }>;
  likelyTriggers: string[];
  preventiveActions: Array<{
    action: string;
    effectiveness: number;
    timing: string;
  }>;
  severity: 'watch' | 'caution' | 'warning' | 'alert';
}

export interface BaselineStats {
  mean: number;
  stdDev: number;
  min: number;
  max: number;
  recentTrend: number;
  lastUpdated: number;
  sampleCount: number;
}

export interface UserTrajectoryProfile {
  userId: string;
  patterns: Map<EmotionalTrajectory, PrecursorPattern>;
  baselines: Map<PrecursorSignal, BaselineStats>;
  recentObservations: PrecursorObservation[];
  trajectoryHistory: Array<{
    trajectory: EmotionalTrajectory;
    startedAt: number;
    precursorsObserved: PrecursorSignal[];
    leadTimeMs: number;
    severity: number;
    duration: number;
  }>;
  vulnerabilities: Map<EmotionalTrajectory, number>;
  lastUpdated: number;
}

export const PRE_TRAJECTORY_CONFIG = {
  MIN_BASELINE_SAMPLES: 10,
  MAX_RECENT_OBSERVATIONS: 100,
  DEVIATION_THRESHOLD: 1.5,
  MAX_PREDICTION_HORIZON_HOURS: 72,
  BASELINE_DECAY_RATE: 0.95,
} as const;

const NEGATIVE_TRAJECTORY_KEYWORDS = [
  'decline',
  'spike',
  'building',
  'dip',
  'surge',
  'withdrawal',
  'cascade',
  'wave',
] as const;

export function isNegativeTrajectory(trajectory: EmotionalTrajectory): boolean {
  return NEGATIVE_TRAJECTORY_KEYWORDS.some((keyword) => trajectory.includes(keyword));
}
