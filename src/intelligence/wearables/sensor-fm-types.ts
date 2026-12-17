/**
 * SensorFM Wearable Feature Encoder domain types.
 *
 * @module intelligence/wearables/sensor-fm-types
 */

export interface DailyWearableAggregate {
  readonly day: string;
  readonly hrvRmssdMs: number;
  readonly restingHeartRateBpm: number;
  readonly sleepDurationMinutes: number;
  readonly sleepEfficiencyPct: number;
  readonly deepSleepMinutes?: number;
  readonly remSleepMinutes?: number;
  readonly steps: number;
  readonly strainScore?: number;
  readonly recoveryScore?: number;
}

export interface RecoveryDomain {
  readonly score: number;
  readonly readinessTier: 'depleted' | 'strained' | 'balanced' | 'primed';
  readonly trendSlopePerDay: number;
  readonly volatility: number;
}

export interface CardioDomain {
  readonly hrvBaselineMs: number;
  readonly hrvDeltaPct: number;
  readonly rhrBaselineBpm: number;
  readonly rhrDeltaBpm: number;
  readonly loadIndex: number;
}

export interface SleepDomain {
  readonly avgDurationHours: number;
  readonly avgEfficiencyPct: number;
  readonly debtMinutes7d: number;
  readonly architectureBalance: number;
  readonly regularityScore: number;
}

export interface AutonomicDomain {
  readonly balanceIndex: number;
  readonly allostaticLoad: number;
  readonly overreachingRisk: 'low' | 'moderate' | 'high';
  readonly latestHrvZScore: number;
}

export interface CoachingSignals {
  readonly recommendedIntensity: 'rest' | 'gentle' | 'moderate' | 'push';
  readonly preferredBctBias:
    'micro_habit_tiny_step' | 'hold_ambiguity' | 'woop_implementation_intention' | 'mi_change_talk';
  readonly summaryLine: string;
}

export interface SensorFMEmbedding {
  readonly schemaVersion: 'sensor-fm-v1';
  readonly windowDays: number;
  readonly inputHash: string;
  readonly latentVector: readonly number[];
  readonly domains: {
    readonly recovery: RecoveryDomain;
    readonly cardiovascular: CardioDomain;
    readonly sleep: SleepDomain;
    readonly autonomicLoad: AutonomicDomain;
  };
  readonly coachingSignals: CoachingSignals;
}
