import { beforeEach, describe, expect, it, vi } from 'vitest';

const logged = vi.hoisted(() => [] as unknown[][]);

vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../utils/safe-logger.js')>();
  return {
    ...actual,
    createLogger: () => {
      const record = (...args: unknown[]) => void logged.push(args);
      const fake = { debug: record, info: record, warn: record, error: record, child: () => fake };
      return fake;
    },
  };
});

import {
  encodeSensorFMFeatures,
  formatSensorFMCoachingContext,
  type DailyWearableAggregate,
} from '../index.js';

function makeSeries(
  days: number,
  fn: (i: number) => Omit<DailyWearableAggregate, 'day'>
): DailyWearableAggregate[] {
  return Array.from({ length: days }, (_, i) => ({
    day: new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10),
    ...fn(i),
  }));
}

beforeEach(() => {
  logged.length = 0;
});

describe('SensorFM wearable feature encoder', () => {
  it('returns null when SENSOR_FM_ENCODER flag is off (byte-identical flag-off parity)', () => {
    const series = makeSeries(35, () => ({
      hrvRmssdMs: 65,
      restingHeartRateBpm: 58,
      sleepDurationMinutes: 460,
      sleepEfficiencyPct: 90,
      steps: 9_000,
      recoveryScore: 80,
    }));
    expect(encodeSensorFMFeatures(series, { env: { SENSOR_FM_ENCODER: 'off' } })).toBeNull();
    expect(logged).toHaveLength(0);
  });

  it('produces deterministic 16-D L2-normalized latent vectors and primed coaching signals', () => {
    const series = makeSeries(35, (i) => ({
      hrvRmssdMs: 68 + i * 0.2,
      restingHeartRateBpm: 54 - i * 0.05,
      sleepDurationMinutes: 475,
      sleepEfficiencyPct: 93,
      deepSleepMinutes: 95,
      remSleepMinutes: 110,
      steps: 9_500,
      strainScore: 10.5,
      recoveryScore: 86,
    }));
    const first = encodeSensorFMFeatures(series, { enabled: true });
    const second = encodeSensorFMFeatures(series, { enabled: true });
    expect(first).not.toBeNull();
    expect(first).toEqual(second);

    const emb = first!;
    expect(emb.schemaVersion).toBe('sensor-fm-v1');
    expect(emb.windowDays).toBe(35);
    expect(emb.latentVector).toHaveLength(16);
    const l2Norm = Math.sqrt(emb.latentVector.reduce((acc, v) => acc + v * v, 0));
    expect(l2Norm).toBeCloseTo(1.0, 3);
    expect(emb.domains.recovery.readinessTier).toBe('primed');
    expect(emb.domains.autonomicLoad.overreachingRisk).toBe('low');
    expect(emb.coachingSignals.recommendedIntensity).toBe('push');
    expect(emb.coachingSignals.preferredBctBias).toBe('woop_implementation_intention');
    expect(formatSensorFMCoachingContext(emb)).toContain('[SENSOR_FM 35d]');
    expect(logged.length).toBeGreaterThanOrEqual(1);
  });

  it('flags depleted / high-overreaching cohorts for tiny-step recovery coaching', () => {
    const strained = makeSeries(35, (i) => ({
      hrvRmssdMs: i === 34 ? 28 : 64,
      restingHeartRateBpm: i >= 28 ? 67 : 56,
      sleepDurationMinutes: i >= 28 ? 330 : 440,
      sleepEfficiencyPct: 74,
      steps: 14_000,
      strainScore: 18.5,
      recoveryScore: i >= 28 ? 32 : 68,
    }));
    const emb = encodeSensorFMFeatures(strained, { enabled: true });
    expect(emb).not.toBeNull();
    expect(emb!.domains.recovery.readinessTier).toBe('depleted');
    expect(emb!.domains.autonomicLoad.overreachingRisk).toBe('high');
    expect(emb!.coachingSignals.recommendedIntensity).toBe('rest');
    expect(emb!.coachingSignals.preferredBctBias).toBe('micro_habit_tiny_step');
    expect(JSON.stringify(logged)).not.toContain('Sam Rivera');
  });
});
