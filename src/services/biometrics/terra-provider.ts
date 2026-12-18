/**
 * Terra Biometrics Provider
 *
 * Handles Terra widget session generation, daily API data fetching, and
 * webhook data transformation for 300+ wearable integrations (including
 * Apple Health).
 *
 * @module services/biometrics/terra-provider
 */

import { createLogger } from '../../utils/safe-logger.js';
import { createMockSnapshot } from './mock-snapshot.js';
import { biometricsConfig } from './oauth-config.js';
import { calculateStressLevel } from './stress-and-events.js';
import type {
  ActivityData,
  BiometricSnapshot,
  HRVData,
  SleepData,
  UserBiometrics,
} from './types.js';

const log = createLogger({ module: 'Biometrics' });

/**
 * Apply incoming Terra data webhook payload onto the user's biometric snapshot.
 */
export function applyTerraWebhookData(
  userId: string,
  user: UserBiometrics,
  dataType: string,
  data: unknown[]
): void {
  if (!user.snapshot) {
    user.snapshot = createMockSnapshot(userId, 'terra');
  }

  const snapshot = user.snapshot;

  for (const entry of data) {
    const terraData = entry as Record<string, unknown>;

    if (dataType === 'sleep' && terraData.sleep_durations_data) {
      const sleepData = terraData.sleep_durations_data as Record<string, unknown>;
      const asleepData = sleepData.asleep as { duration_asleep_state_seconds?: number } | undefined;
      const durationHours = (asleepData?.duration_asleep_state_seconds || 0) / 3600;
      const qualityScore = sleepData.sleep_efficiency as number | undefined;

      // Only set sleep data if we have duration; do not fabricate missing fields
      if (durationHours > 0) {
        snapshot.sleep = {
          duration: durationHours,
          qualityScore,
        };
      }
    }

    if (dataType === 'activity' && terraData.active_durations_data) {
      const activityData = terraData.active_durations_data as Record<string, number>;
      const existingActivity = snapshot.activity;
      snapshot.activity = {
        steps: activityData.steps || existingActivity?.steps || 0,
        activeMinutes:
          (activityData.activity_seconds || 0) / 60 || existingActivity?.activeMinutes || 0,
        caloriesBurned: activityData.calories || existingActivity?.caloriesBurned || 0,
        hoursSinceActivity: existingActivity?.hoursSinceActivity ?? 1,
        standingHours: existingActivity?.standingHours ?? 8,
      };
    }

    if (dataType === 'body' && terraData.heart_rate_data) {
      const hrvData = terraData.heart_rate_data as { hrv_samples_sdnn?: Array<{ hrv: number }> };
      if (hrvData.hrv_samples_sdnn?.[0]) {
        const currentHrv = hrvData.hrv_samples_sdnn[0].hrv;
        const baseline = snapshot.hrv?.baseline ?? 50;
        snapshot.hrv = {
          current: currentHrv,
          baseline,
          deviationPercent: ((currentHrv - baseline) / baseline) * 100,
          timestamp: new Date(),
        };
      }
    }
  }

  user.lastSync = new Date();
  log.debug({ userId, dataType, entriesCount: data.length }, 'Terra data processed');
}

/**
 * Fetch biometric data from Terra API.
 */
export async function fetchTerraData(
  userId: string,
  terraUserId: string
): Promise<BiometricSnapshot> {
  if (!biometricsConfig.terra.apiKey || !biometricsConfig.terra.devId) {
    log.warn('Terra API not configured');
    throw new Error('Terra API not configured');
  }

  try {
    const today = new Date().toISOString().split('T')[0];

    const response = await fetch(
      `https://api.tryterra.co/v2/daily?user_id=${terraUserId}&start_date=${today}&end_date=${today}`,
      {
        headers: {
          'dev-id': biometricsConfig.terra.devId,
          'x-api-key': biometricsConfig.terra.apiKey,
        },
      }
    );

    if (!response.ok) {
      log.warn({ status: response.status }, 'Terra API request failed');
      throw new Error(`Terra API request failed (${response.status})`);
    }

    const data = (await response.json()) as {
      data?: Array<{
        sleep_data?: {
          sleep_duration_in_hours?: number;
          sleep_score?: number;
          deep_sleep_duration_hours?: number;
          rem_sleep_duration_hours?: number;
        };
        activity_data?: {
          steps?: number;
          active_durations_data?: { activity_seconds?: number };
          calories_data?: { total_burned_calories?: number };
        };
        heart_data?: {
          hrv_data?: { hrv?: { avg_hrv_sdnn?: number } };
        };
      }>;
    };

    let sleepData: SleepData | null = null;
    let activityData: ActivityData | null = null;
    let hrvData: HRVData | null = null;

    if (data.data?.[0]) {
      const d = data.data[0];

      if (d.sleep_data && d.sleep_data.sleep_duration_in_hours) {
        sleepData = {
          duration: d.sleep_data.sleep_duration_in_hours,
          qualityScore: d.sleep_data.sleep_score,
          deepSleepPercent:
            d.sleep_data.deep_sleep_duration_hours && d.sleep_data.sleep_duration_in_hours
              ? (d.sleep_data.deep_sleep_duration_hours / d.sleep_data.sleep_duration_in_hours) *
                100
              : undefined,
          remSleepPercent:
            d.sleep_data.rem_sleep_duration_hours && d.sleep_data.sleep_duration_in_hours
              ? (d.sleep_data.rem_sleep_duration_hours / d.sleep_data.sleep_duration_in_hours) * 100
              : undefined,
        };
      }

      if (d.activity_data) {
        activityData = {
          steps: d.activity_data.steps ?? 0,
          activeMinutes: Math.round(
            (d.activity_data.active_durations_data?.activity_seconds ?? 0) / 60
          ),
          caloriesBurned: d.activity_data.calories_data?.total_burned_calories ?? 0,
          hoursSinceActivity: 0,
          standingHours: 0,
        };
      }

      if (d.heart_data?.hrv_data?.hrv?.avg_hrv_sdnn) {
        hrvData = {
          current: d.heart_data.hrv_data.hrv.avg_hrv_sdnn,
          baseline: d.heart_data.hrv_data.hrv.avg_hrv_sdnn,
          deviationPercent: 0,
          timestamp: new Date(),
        };
      }
    }

    const stressLevel = calculateStressLevel(hrvData);

    return {
      userId,
      platform: 'terra',
      timestamp: new Date(),
      hrv: hrvData,
      sleep: sleepData,
      activity: activityData,
      recovery: null,
      stressLevel,
    };
  } catch (error) {
    log.error({ error: String(error) }, 'Terra data fetch error');
    throw error;
  }
}
