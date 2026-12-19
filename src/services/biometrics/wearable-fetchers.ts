/**
 * Wearable Platform Data Fetchers (Google Fit, Oura, Whoop)
 *
 * Fetches and normalizes biometric snapshots from Google Fit, Oura Ring,
 * and Whoop APIs.
 *
 * @module services/biometrics/wearable-fetchers
 */

import { getCircuitBreaker } from '../../utils/circuit-breaker.js';
import { calculateStressFromOura, calculateStressLevel } from './stress-and-events.js';
import type { BiometricSnapshot, HRVData, RecoveryData, SleepData } from './types.js';

const whoopCircuitBreaker = getCircuitBreaker('whoop-api', {
  failureThreshold: 5,
  resetTimeout: 120_000, // 2 minutes
  successThreshold: 2,
});

export async function fetchGoogleFitData(
  userId: string,
  accessToken: string
): Promise<BiometricSnapshot> {
  const now = Date.now();
  const dayAgo = now - 24 * 60 * 60 * 1000;

  const hrvResponse = await fetch(
    `https://www.googleapis.com/fitness/v1/users/me/dataset:aggregate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        aggregateBy: [{ dataTypeName: 'com.google.heart_rate.bpm' }],
        bucketByTime: { durationMillis: 3600000 },
        startTimeMillis: dayAgo,
        endTimeMillis: now,
      }),
    }
  );

  const stressLevel = calculateStressLevel(null);

  return {
    userId,
    platform: 'googlefit',
    timestamp: new Date(),
    hrv: null,
    sleep: null,
    activity: null,
    recovery: null,
    stressLevel,
    raw: hrvResponse.ok ? ((await hrvResponse.json()) as Record<string, unknown>) : undefined,
  };
}

export async function fetchOuraData(
  userId: string,
  accessToken: string
): Promise<BiometricSnapshot> {
  const today = new Date().toISOString().split('T')[0];

  const sleepResponse = await fetch(
    `https://api.ouraring.com/v2/usercollection/daily_sleep?start_date=${today}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  const readinessResponse = await fetch(
    `https://api.ouraring.com/v2/usercollection/daily_readiness?start_date=${today}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  let sleepData: SleepData | null = null;
  let recoveryData: RecoveryData | null = null;

  if (sleepResponse.ok) {
    const sleep = (await sleepResponse.json()) as {
      data: Array<{
        total_sleep_duration: number;
        deep_sleep_duration: number;
        rem_sleep_duration: number;
        awake_time: number;
        score: number;
      }>;
    };
    if (sleep.data?.[0]) {
      const s = sleep.data[0];
      sleepData = {
        duration: s.total_sleep_duration / 3600,
        deepSleepPercent: (s.deep_sleep_duration / s.total_sleep_duration) * 100,
        remSleepPercent: (s.rem_sleep_duration / s.total_sleep_duration) * 100,
        disturbances: Math.round(s.awake_time / 300),
        qualityScore: s.score,
      };
    }
  }

  if (readinessResponse.ok) {
    const readiness = (await readinessResponse.json()) as {
      data: Array<{
        score: number;
        contributors: {
          sleep_balance: number;
          hrv_balance: number;
          resting_heart_rate: number;
          activity_balance: number;
        };
      }>;
    };
    if (readiness.data?.[0]) {
      const r = readiness.data[0];
      recoveryData = {
        score: r.score,
        readiness:
          r.score >= 85 ? 'peak' : r.score >= 70 ? 'high' : r.score >= 50 ? 'moderate' : 'low',
        factors: {
          sleep: r.contributors.sleep_balance,
          hrv: r.contributors.hrv_balance,
          restingHR: r.contributors.resting_heart_rate,
          activity: r.contributors.activity_balance,
        },
      };
    }
  }

  const stressLevel = calculateStressFromOura(sleepData, recoveryData);

  return {
    userId,
    platform: 'oura',
    timestamp: new Date(),
    hrv: null,
    sleep: sleepData,
    activity: null,
    recovery: recoveryData,
    stressLevel,
  };
}

export async function fetchWhoopData(
  userId: string,
  accessToken: string
): Promise<BiometricSnapshot> {
  const recoveryResponse = await whoopCircuitBreaker.execute(() =>
    fetch('https://api.prod.whoop.com/developer/v1/recovery?limit=1', {
      headers: { Authorization: `Bearer ${accessToken}` },
    })
  );

  let recoveryData: RecoveryData | null = null;
  let hrvData: HRVData | null = null;

  if (recoveryResponse.ok) {
    const recovery = (await recoveryResponse.json()) as {
      records: Array<{
        score: {
          recovery_score: number;
          hrv_rmssd_milli: number;
          resting_heart_rate: number;
        };
      }>;
    };
    if (recovery.records?.[0]) {
      const r = recovery.records[0].score;
      recoveryData = {
        score: r.recovery_score,
        readiness: r.recovery_score >= 67 ? 'peak' : r.recovery_score >= 34 ? 'moderate' : 'low',
        factors: {
          sleep: 0,
          hrv: r.hrv_rmssd_milli,
          restingHR: r.resting_heart_rate,
          activity: 0,
        },
      };
      hrvData = {
        current: r.hrv_rmssd_milli,
        baseline: r.hrv_rmssd_milli,
        deviationPercent: 0,
        timestamp: new Date(),
      };
    }
  }

  const stressLevel = calculateStressLevel(hrvData);

  return {
    userId,
    platform: 'whoop',
    timestamp: new Date(),
    hrv: hrvData,
    sleep: null,
    activity: null,
    recovery: recoveryData,
    stressLevel,
  };
}
