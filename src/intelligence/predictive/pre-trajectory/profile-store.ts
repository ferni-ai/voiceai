/**
 * User profile storage, baseline EMA updates, and default population patterns
 * for Pre-Trajectory Detection.
 *
 * @module intelligence/predictive/pre-trajectory/profile-store
 */

import {
  PRE_TRAJECTORY_CONFIG,
  type BaselineStats,
  type EmotionalTrajectory,
  type PrecursorPattern,
  type UserTrajectoryProfile,
} from './types.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export const userProfiles = new Map<string, UserTrajectoryProfile>();

const COMMON_PATTERNS: ReadonlyArray<{
  trajectory: EmotionalTrajectory;
  signals: PrecursorPattern['signals'];
}> = [
  {
    trajectory: 'mood_decline',
    signals: [
      {
        signal: 'sleep_pattern_change',
        direction: 'decrease',
        typicalLeadTime: 3 * DAY_MS,
        reliability: 0.6,
        weight: 0.8,
      },
      {
        signal: 'energy_fluctuation',
        direction: 'decrease',
        typicalLeadTime: 2 * DAY_MS,
        reliability: 0.5,
        weight: 0.7,
      },
      {
        signal: 'valence_shift',
        direction: 'decrease',
        typicalLeadTime: 1 * DAY_MS,
        reliability: 0.7,
        weight: 0.9,
      },
    ],
  },
  {
    trajectory: 'anxiety_spike',
    signals: [
      {
        signal: 'rumination_increase',
        direction: 'increase',
        typicalLeadTime: 2 * DAY_MS,
        reliability: 0.7,
        weight: 0.9,
      },
      {
        signal: 'future_focus_change',
        direction: 'increase',
        typicalLeadTime: 1 * DAY_MS,
        reliability: 0.5,
        weight: 0.6,
      },
      {
        signal: 'emotional_volatility',
        direction: 'increase',
        typicalLeadTime: 1 * DAY_MS,
        reliability: 0.6,
        weight: 0.7,
      },
    ],
  },
  {
    trajectory: 'burnout_cascade',
    signals: [
      {
        signal: 'self_care_drop',
        direction: 'decrease',
        typicalLeadTime: 7 * DAY_MS,
        reliability: 0.7,
        weight: 0.9,
      },
      {
        signal: 'work_stress_signals',
        direction: 'increase',
        typicalLeadTime: 5 * DAY_MS,
        reliability: 0.6,
        weight: 0.8,
      },
      {
        signal: 'social_pattern_change',
        direction: 'decrease',
        typicalLeadTime: 4 * DAY_MS,
        reliability: 0.5,
        weight: 0.6,
      },
    ],
  },
];

function initializeCommonPatterns(profile: UserTrajectoryProfile): void {
  for (const patternData of COMMON_PATTERNS) {
    profile.patterns.set(patternData.trajectory, {
      trajectory: patternData.trajectory,
      signals: patternData.signals.map((s) => ({ ...s })),
      accuracy: 0.5,
      observationCount: 0,
    });
  }
}

export function getOrCreateProfile(userId: string): UserTrajectoryProfile {
  let profile = userProfiles.get(userId);

  if (!profile) {
    profile = {
      userId,
      patterns: new Map(),
      baselines: new Map(),
      recentObservations: [],
      trajectoryHistory: [],
      vulnerabilities: new Map(),
      lastUpdated: Date.now(),
    };
    userProfiles.set(userId, profile);
    initializeCommonPatterns(profile);
  }

  return profile;
}

export function updateBaseline(baseline: BaselineStats, value: number): void {
  const decay = PRE_TRAJECTORY_CONFIG.BASELINE_DECAY_RATE;

  baseline.mean = baseline.mean * decay + value * (1 - decay);

  const deviation = Math.abs(value - baseline.mean);
  baseline.stdDev = baseline.stdDev * decay + deviation * (1 - decay);
  baseline.stdDev = Math.max(0.05, baseline.stdDev);

  baseline.min = Math.min(baseline.min, value);
  baseline.max = Math.max(baseline.max, value);

  baseline.sampleCount++;
  baseline.lastUpdated = Date.now();
}
