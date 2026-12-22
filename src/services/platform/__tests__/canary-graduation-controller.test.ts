import { describe, expect, it, vi } from 'vitest';
import type { EvalDriftSummary } from '../../analytics/bq-eval-drift.js';
import type { WebRtcQualitySummary } from '../../analytics/webrtc-quality-store.js';
import { runCanaryGraduationCycle } from '../canary-graduation-controller.js';
import type { FlagRolloutConfig, RolloutConfigStore } from '../cohort-rollout-engine.js';

function makeStore(
  initial: Record<string, FlagRolloutConfig>,
  globalKill = false
): {
  store: RolloutConfigStore;
  configs: Map<string, FlagRolloutConfig>;
} {
  const configs = new Map<string, FlagRolloutConfig>(Object.entries(initial));
  const store: RolloutConfigStore = {
    getFlagConfig: vi.fn(async (flagName) => configs.get(flagName) ?? null),
    setFlagConfig: vi.fn(async (cfg) => {
      configs.set(cfg.flagName, cfg);
    }),
    isGlobalKillSwitchActive: vi.fn(async () => globalKill),
    setGlobalKillSwitch: vi.fn(async () => undefined),
  };
  return { store, configs };
}

const healthyDrift: EvalDriftSummary = {
  source: 'bigquery',
  latestRunId: 'live-20261221-abc123',
  latestTs: '2026-12-21T20:00:00Z',
  driftedCount: 0,
  metrics: [],
};

const healthyWebRtc: WebRtcQualitySummary = {
  sampleCount: 12,
  p50RttMs: 45,
  p95RttMs: 90,
  p95JitterMs: 8,
  avgPacketLossRate: 0.002,
  avgConcealmentRatio: 0.005,
  p95JitterBufferDelayMs: 30,
  avgEstimatedMos: 4.2,
  p10EstimatedMos: 3.9,
  mosBand: 'good',
  degradedSessions: 0,
};

const NOW = 1_800_000_000_000;
const TWO_DAYS_AGO = NOW - 48 * 60 * 60 * 1000;

describe('canary-graduation-controller', () => {
  it('is a complete no-op when AUTO_CANARY_GRADUATION is off', async () => {
    const { store } = makeStore({});
    const res = await runCanaryGraduationCycle({
      store,
      env: { AUTO_CANARY_FLAGS: 'TURN_METRICS_BQ' },
    });
    expect(res).toEqual({ skipped: true, reason: 'flag_off', decisions: [] });
    expect(store.getFlagConfig).not.toHaveBeenCalled();
  });

  it('promotes a soaked healthy flag by one ring (5% -> 25%)', async () => {
    const { store, configs } = makeStore({
      TURN_METRICS_BQ: {
        flagName: 'TURN_METRICS_BQ',
        ring: '5%',
        ownerUserIds: [],
        killed: false,
        updatedAtMs: TWO_DAYS_AGO,
        version: 2,
      },
    });
    const res = await runCanaryGraduationCycle({
      store,
      readEvalDrift: async () => healthyDrift,
      getWebRtcSummary: () => healthyWebRtc,
      nowMs: () => NOW,
      env: { AUTO_CANARY_GRADUATION: 'on', AUTO_CANARY_FLAGS: 'TURN_METRICS_BQ,NOT_A_REAL_FLAG' },
    });
    expect(res.skipped).toBe(false);
    expect(res.decisions).toEqual([
      {
        flagName: 'TURN_METRICS_BQ',
        action: 'promote',
        fromRing: '5%',
        toRing: '25%',
        reason: 'auto_promote_healthy_canary',
      },
    ]);
    expect(configs.get('TURN_METRICS_BQ')?.ring).toBe('25%');
    expect(configs.get('TURN_METRICS_BQ')?.version).toBe(3);
  });

  it('holds when soak window has not elapsed or eval drift signal is absent', async () => {
    const { store } = makeStore({
      TURN_METRICS_BQ: {
        flagName: 'TURN_METRICS_BQ',
        ring: 'owner',
        ownerUserIds: ['u1'],
        killed: false,
        updatedAtMs: NOW - 60_000,
        version: 1,
      },
    });
    const soakRes = await runCanaryGraduationCycle({
      store,
      readEvalDrift: async () => healthyDrift,
      getWebRtcSummary: () => healthyWebRtc,
      nowMs: () => NOW,
      env: { AUTO_CANARY_GRADUATION: 'on', AUTO_CANARY_FLAGS: 'TURN_METRICS_BQ' },
    });
    expect(soakRes.decisions[0]?.action).toBe('hold');
    expect(soakRes.decisions[0]?.reason).toBe('soak_window_active');

    const noSignalRes = await runCanaryGraduationCycle({
      store,
      readEvalDrift: async () => null,
      getWebRtcSummary: () => healthyWebRtc,
      nowMs: () => NOW + 72 * 60 * 60 * 1000,
      env: { AUTO_CANARY_GRADUATION: 'on', AUTO_CANARY_FLAGS: 'TURN_METRICS_BQ' },
    });
    expect(noSignalRes.decisions[0]?.action).toBe('hold');
    expect(noSignalRes.decisions[0]?.reason).toBe('awaiting_eval_signal');
    expect(store.setFlagConfig).not.toHaveBeenCalled();
  });

  it('rolls back immediately on eval drift or degraded WebRTC MOS', async () => {
    const { store, configs } = makeStore({
      TURN_METRICS_BQ: {
        flagName: 'TURN_METRICS_BQ',
        ring: '25%',
        ownerUserIds: [],
        killed: false,
        updatedAtMs: NOW - 10_000,
        version: 4,
      },
    });
    const driftRes = await runCanaryGraduationCycle({
      store,
      readEvalDrift: async () => ({ ...healthyDrift, driftedCount: 2 }),
      getWebRtcSummary: () => healthyWebRtc,
      nowMs: () => NOW,
      env: { AUTO_CANARY_GRADUATION: 'on', AUTO_CANARY_FLAGS: 'TURN_METRICS_BQ' },
    });
    expect(driftRes.decisions[0]).toMatchObject({
      action: 'rollback',
      fromRing: '25%',
      toRing: '5%',
      reason: 'auto_rollback_eval_drift',
    });
    expect(configs.get('TURN_METRICS_BQ')?.ring).toBe('5%');

    const mosRes = await runCanaryGraduationCycle({
      store,
      readEvalDrift: async () => healthyDrift,
      getWebRtcSummary: () => ({ ...healthyWebRtc, avgEstimatedMos: 2.8, mosBand: 'poor' }),
      nowMs: () => NOW,
      env: { AUTO_CANARY_GRADUATION: 'on', AUTO_CANARY_FLAGS: 'TURN_METRICS_BQ' },
    });
    expect(mosRes.decisions[0]).toMatchObject({
      action: 'rollback',
      fromRing: '5%',
      toRing: 'owner',
      reason: 'auto_rollback_mos_degraded',
    });
    expect(configs.get('TURN_METRICS_BQ')?.ring).toBe('owner');
  });

  it('skips cycle cleanly when global kill switch is active', async () => {
    const { store } = makeStore({}, true);
    const res = await runCanaryGraduationCycle({
      store,
      env: { AUTO_CANARY_GRADUATION: 'on', AUTO_CANARY_FLAGS: 'TURN_METRICS_BQ' },
    });
    expect(res).toEqual({ skipped: true, reason: 'global_kill_switch', decisions: [] });
  });
});
