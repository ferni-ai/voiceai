import type { IncomingMessage, ServerResponse } from 'http';
import { describe, expect, it } from 'vitest';
import { encodeUserBiometricWindow, handlePassiveSyncJob } from '../passive-sync-job.js';

describe('passive-sync-job', () => {
  it('encodes 35-day daily wearable aggregates into a zero-PII SensorFM summary when enabled', () => {
    const off = encodeUserBiometricWindow(
      [{ date: '2026-12-15', sleepDurationMinutes: 420, hrvRmssdMs: 55, restingHeartRateBpm: 58 }],
      { SENSOR_FM_ENCODER: 'off' }
    );
    expect(off).toBeNull();

    const on = encodeUserBiometricWindow(
      [
        {
          date: '2026-12-14',
          sleepDurationMinutes: 460,
          sleepEfficiencyPct: 90,
          hrvRmssdMs: 65,
          restingHeartRateBpm: 54,
          steps: 9200,
          recoveryScore: 84,
        },
        {
          date: '2026-12-15',
          sleepDurationMinutes: 450,
          sleepEfficiencyPct: 88,
          hrvRmssdMs: 62,
          restingHeartRateBpm: 55,
          steps: 8700,
          recoveryScore: 81,
        },
      ],
      { SENSOR_FM_ENCODER: 'on' }
    );
    expect(on).not.toBeNull();
    expect(on?.schemaVersion).toBe('sensor-fm-v1');
    expect(on?.windowDays).toBe(2);
    expect(on?.coachingContextLine).toContain('[SENSOR_FM 2d]');
  });

  it('skips cleanly when SENSOR_FM_ENCODER is off', async () => {
    const prev = process.env.SENSOR_FM_ENCODER;
    process.env.SENSOR_FM_ENCODER = 'off';
    let statusCode = 0;
    let payload = '';
    const req = { url: '/api/jobs/passive-sync' } as IncomingMessage;
    const res = {
      writeHead: (code: number) => {
        statusCode = code;
      },
      end: (body: string) => {
        payload = body;
      },
    } as unknown as ServerResponse;
    try {
      await handlePassiveSyncJob(req, res);
      expect(statusCode).toBe(200);
      expect(JSON.parse(payload)).toMatchObject({ success: true, skipped: 'flag_off' });
    } finally {
      if (prev === undefined) delete process.env.SENSOR_FM_ENCODER;
      else process.env.SENSOR_FM_ENCODER = prev;
    }
  });
});
