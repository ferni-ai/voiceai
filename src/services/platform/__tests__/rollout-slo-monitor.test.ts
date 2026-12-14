import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FlagName } from '../../../config/flag-manifest.js';

vi.unmock('../../../utils/safe-logger.js');
import type {
  FlagRolloutConfig,
  LiveKitRoomAttributeSink,
  RolloutConfigStore,
} from '../cohort-rollout-engine.js';
import {
  createBigQuerySloProvider,
  DEFAULT_SLO_THRESHOLDS,
  evaluateSloHealth,
  type LiveSloSnapshot,
  type SloDataProvider,
} from '../rollout-slo-bigquery.js';
import {
  createRolloutSloMonitor,
  SLO_REVERT_BUDGET_MS,
  type RolloutBatchSpec,
} from '../rollout-slo-monitor.js';

const NON_CRISIS_FLAG: FlagName = 'STYLE_PROFILE';
const SECOND_FLAG: FlagName = 'THEORY_OF_MIND';
const CRISIS_GATED_FLAG: FlagName = 'REPAIR_MODE';

const HEALTHY_SNAPSHOT: LiveSloSnapshot = {
  ttfaP95Ms: 420,
  bargeInErrorRate: 0.008,
  promiseOutcomeFailRate: 0.004,
  crashRate: 0.0005,
  wave7ChecksFresh: true,
  wave7ChecksCount: 27,
  wave7MaxAgeMinutes: 12,
  observedAtMs: 1_700_000_000_000,
};

function createMemoryStore(initial: FlagRolloutConfig[] = []): RolloutConfigStore & {
  configs: Map<FlagName, FlagRolloutConfig>;
  reads: number;
  writes: number;
} {
  const configs = new Map<FlagName, FlagRolloutConfig>();
  for (const cfg of initial) configs.set(cfg.flagName, cfg);
  let globalKill = false;
  const store = {
    configs,
    reads: 0,
    writes: 0,
    async getFlagConfig(flagName: FlagName): Promise<FlagRolloutConfig | null> {
      store.reads += 1;
      return configs.get(flagName) ?? null;
    },
    async setFlagConfig(config: FlagRolloutConfig): Promise<void> {
      store.writes += 1;
      configs.set(config.flagName, config);
    },
    async isGlobalKillSwitchActive(): Promise<boolean> {
      store.reads += 1;
      return globalKill;
    },
    async setGlobalKillSwitch(active: boolean): Promise<void> {
      store.writes += 1;
      globalKill = active;
    },
  };
  return store;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('rollout-slo-monitor', () => {
  it('detects all five SLO burn dimensions and accepts healthy snapshots', () => {
    expect(evaluateSloHealth(HEALTHY_SNAPSHOT, DEFAULT_SLO_THRESHOLDS)).toEqual({
      healthy: true,
      breaches: [],
    });

    expect(evaluateSloHealth({ ...HEALTHY_SNAPSHOT, ttfaP95Ms: 950 }).breaches).toContain(
      'ttfa_p95_burn'
    );
    expect(evaluateSloHealth({ ...HEALTHY_SNAPSHOT, bargeInErrorRate: 0.05 }).breaches).toContain(
      'barge_in_error_burn'
    );
    expect(
      evaluateSloHealth({ ...HEALTHY_SNAPSHOT, promiseOutcomeFailRate: 0.04 }).breaches
    ).toContain('promise_outcome_fail_burn');
    expect(evaluateSloHealth({ ...HEALTHY_SNAPSHOT, crashRate: 0.01 }).breaches).toContain(
      'crash_rate_burn'
    );
    expect(evaluateSloHealth({ ...HEALTHY_SNAPSHOT, wave7ChecksCount: 26 }).breaches).toContain(
      'wave7_freshness_stale'
    );
    expect(evaluateSloHealth({ ...HEALTHY_SNAPSHOT, wave7ChecksFresh: false }).breaches).toContain(
      'wave7_freshness_stale'
    );
    expect(evaluateSloHealth({ ...HEALTHY_SNAPSHOT, wave7MaxAgeMinutes: 90 }).breaches).toContain(
      'wave7_freshness_stale'
    );
  });

  it('auto-reverts active batch in <60s on SLO burn and syncs LiveKit kill attributes', async () => {
    const store = createMemoryStore([
      {
        flagName: NON_CRISIS_FLAG,
        ring: '25%',
        killed: false,
        ownerUserIds: ['owner-sam-01'],
        updatedAtMs: 1_000,
        version: 4,
      },
      {
        flagName: SECOND_FLAG,
        ring: '5%',
        killed: false,
        ownerUserIds: ['owner-sam-01'],
        updatedAtMs: 1_000,
        version: 2,
      },
    ]);
    const syncedAttrs: Array<Record<string, string>> = [];
    const roomSink: LiveKitRoomAttributeSink = {
      async setAttributes(attrs): Promise<void> {
        syncedAttrs.push(attrs);
      },
    };
    let clockMs = 10_000;
    const monitor = createRolloutSloMonitor({
      store,
      roomSink,
      nowMs: () => {
        clockMs += 50;
        return clockMs;
      },
      sloProvider: {
        async fetchLiveSlo(): Promise<LiveSloSnapshot> {
          return { ...HEALTHY_SNAPSHOT, ttfaP95Ms: 1_450, crashRate: 0.02 };
        },
      },
    });
    const batch: RolloutBatchSpec = {
      batchId: 'wave0-batch-01',
      flags: [
        { flagName: NON_CRISIS_FLAG, lane: 'none', soakElapsedMs: 3_600_000, minSoakMs: 600_000 },
        { flagName: SECOND_FLAG, lane: 'none', soakElapsedMs: 3_600_000, minSoakMs: 600_000 },
      ],
    };

    const report = await monitor.evaluateBatch(batch, { COHORT_ROLLOUT_ENGINE: 'on' });

    expect(report.status).toBe('slo_burn_reverted');
    expect(report.breaches).toEqual(['ttfa_p95_burn', 'crash_rate_burn']);
    expect(report.withinSloRevertBudget).toBe(true);
    expect(report.elapsedMs).toBeLessThan(SLO_REVERT_BUDGET_MS);
    expect(report.actions.every((a) => a.action === 'reverted' && a.toRing === 'off')).toBe(true);
    expect(store.configs.get(NON_CRISIS_FLAG)?.ring).toBe('off');
    expect(store.configs.get(NON_CRISIS_FLAG)?.killed).toBe(true);
    expect(store.configs.get(SECOND_FLAG)?.ring).toBe('off');
    expect(store.configs.get(SECOND_FLAG)?.killed).toBe(true);
    expect(syncedAttrs).toHaveLength(1);
    expect(syncedAttrs[0]['ferni.rollout.killed']).toBe('true');
  });

  it('auto-advances eligible non-crisis flags and refuses crisis-lane without crisisOwnerApproved', async () => {
    const store = createMemoryStore([
      {
        flagName: NON_CRISIS_FLAG,
        ring: '5%',
        killed: false,
        ownerUserIds: ['owner-mia'],
        updatedAtMs: 1_000,
        version: 2,
      },
      {
        flagName: CRISIS_GATED_FLAG,
        ring: 'owner',
        killed: false,
        ownerUserIds: ['owner-mia'],
        updatedAtMs: 1_000,
        version: 1,
      },
      {
        flagName: SECOND_FLAG,
        ring: 'owner',
        killed: false,
        ownerUserIds: ['owner-mia'],
        updatedAtMs: 1_000,
        version: 1,
      },
    ]);
    const monitor = createRolloutSloMonitor({
      store,
      sloProvider: {
        async fetchLiveSlo(): Promise<LiveSloSnapshot> {
          return HEALTHY_SNAPSHOT;
        },
      },
    });
    const batch: RolloutBatchSpec = {
      batchId: 'wave0-mixed-batch',
      flags: [
        { flagName: NON_CRISIS_FLAG, lane: 'none', soakElapsedMs: 1_200_000, minSoakMs: 600_000 },
        {
          flagName: CRISIS_GATED_FLAG,
          lane: 'crisis',
          crisisOwnerApproved: false,
          soakElapsedMs: 1_200_000,
          minSoakMs: 600_000,
        },
        { flagName: SECOND_FLAG, lane: 'none', soakElapsedMs: 100_000, minSoakMs: 600_000 },
      ],
    };

    const report = await monitor.evaluateBatch(batch, { COHORT_ROLLOUT_ENGINE: 'on' });

    expect(report.status).toBe('healthy');
    expect(report.actions.find((a) => a.flagName === NON_CRISIS_FLAG)?.action).toBe('advanced');
    expect(store.configs.get(NON_CRISIS_FLAG)?.ring).toBe('25%');

    const crisisAction = report.actions.find((a) => a.flagName === CRISIS_GATED_FLAG);
    expect(crisisAction?.action).toBe('refused_crisis_approval_required');
    expect(store.configs.get(CRISIS_GATED_FLAG)?.ring).toBe('owner');

    expect(report.actions.find((a) => a.flagName === SECOND_FLAG)?.action).toBe('soak_pending');

    const approvedReport = await monitor.evaluateBatch(
      {
        batchId: 'wave0-crisis-approved',
        flags: [
          {
            flagName: CRISIS_GATED_FLAG,
            lane: 'crisis',
            crisisOwnerApproved: true,
            soakElapsedMs: 1_200_000,
            minSoakMs: 600_000,
          },
        ],
      },
      { COHORT_ROLLOUT_ENGINE: 'on' }
    );
    expect(approvedReport.actions[0].action).toBe('advanced');
    expect(store.configs.get(CRISIS_GATED_FLAG)?.ring).toBe('5%');
  });

  it('reverts fail-closed when BigQuery SLO provider throws', async () => {
    const store = createMemoryStore([
      {
        flagName: NON_CRISIS_FLAG,
        ring: '25%',
        killed: false,
        ownerUserIds: [],
        updatedAtMs: 1_000,
        version: 1,
      },
    ]);
    const monitor = createRolloutSloMonitor({
      store,
      sloProvider: {
        async fetchLiveSlo(): Promise<LiveSloSnapshot> {
          throw new Error('bigquery_http_503');
        },
      },
    });

    const report = await monitor.evaluateBatch(
      {
        batchId: 'wave0-bq-down',
        flags: [
          { flagName: NON_CRISIS_FLAG, lane: 'none', soakElapsedMs: 900_000, minSoakMs: 600_000 },
        ],
      },
      { COHORT_ROLLOUT_ENGINE: 'on' }
    );

    expect(report.status).toBe('provider_error_reverted');
    expect(report.withinSloRevertBudget).toBe(true);
    expect(store.configs.get(NON_CRISIS_FLAG)?.ring).toBe('off');
    expect(store.configs.get(NON_CRISIS_FLAG)?.killed).toBe(true);
  });

  it('preserves byte-identical flag-off parity with zero provider, store, or sink calls', async () => {
    const store = createMemoryStore();
    const fetchSpy = vi.fn(async () => HEALTHY_SNAPSHOT);
    const provider: SloDataProvider = { fetchLiveSlo: fetchSpy };
    const sinkSpy = vi.fn(async () => {});
    const monitor = createRolloutSloMonitor({
      store,
      sloProvider: provider,
      roomSink: { setAttributes: sinkSpy },
    });

    const report = await monitor.evaluateBatch(
      {
        batchId: 'wave0-off',
        flags: [
          { flagName: NON_CRISIS_FLAG, lane: 'none', soakElapsedMs: 900_000, minSoakMs: 600_000 },
        ],
      },
      { COHORT_ROLLOUT_ENGINE: 'off' }
    );

    expect(report.status).toBe('flag_off');
    expect(report.actions).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(sinkSpy).not.toHaveBeenCalled();
    expect(store.reads).toBe(0);
    expect(store.writes).toBe(0);
  });

  it('parses BigQuery REST v2 SLO rows and fails closed on HTTP or empty responses', async () => {
    const okProvider = createBigQuerySloProvider({
      projectId: 'johnb-2025',
      dataset: 'ferni_slo',
      getAccessToken: async () => 'fake-token',
      fetchImpl: (async () =>
        new Response(
          JSON.stringify({
            rows: [
              {
                f: [
                  { v: '390' },
                  { v: '0.01' },
                  { v: '0.005' },
                  { v: '0.001' },
                  { v: 'true' },
                  { v: '27' },
                  { v: '8' },
                ],
              },
            ],
          }),
          { status: 200 }
        )) as typeof fetch,
    });
    const parsed = await okProvider.fetchLiveSlo('wave0-bq-parse', 15);
    expect(parsed.ttfaP95Ms).toBe(390);
    expect(parsed.wave7ChecksFresh).toBe(true);
    expect(parsed.wave7ChecksCount).toBe(27);

    const errProvider = createBigQuerySloProvider({
      getAccessToken: async () => 'fake-token',
      fetchImpl: (async () => new Response('boom', { status: 500 })) as typeof fetch,
    });
    await expect(errProvider.fetchLiveSlo('wave0-bq-err', 15)).rejects.toThrow('bigquery_http_500');
  });

  it('logs structured batch evaluations with >= 1 real log call and zero leaked PII', async () => {
    const store = createMemoryStore([
      {
        flagName: NON_CRISIS_FLAG,
        ring: '5%',
        killed: false,
        ownerUserIds: ['Sam Rivera sam.rivera@example.com 555-0199 Biscuit'],
        updatedAtMs: 1_000,
        version: 1,
      },
    ]);
    const monitor = createRolloutSloMonitor({
      store,
      sloProvider: {
        async fetchLiveSlo(): Promise<LiveSloSnapshot> {
          return HEALTHY_SNAPSHOT;
        },
      },
    });
    const loggedLines: string[] = [];
    const stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      loggedLines.push(String(chunk));
      return true;
    });

    await monitor.evaluateBatch(
      {
        batchId: 'wave0-pii-check',
        flags: [
          {
            flagName: NON_CRISIS_FLAG,
            lane: 'none',
            ownerUserIds: ['Sam Rivera sam.rivera@example.com 555-0199 Mia Biscuit'],
            soakElapsedMs: 1_000_000,
            minSoakMs: 600_000,
          },
        ],
      },
      { COHORT_ROLLOUT_ENGINE: 'on' }
    );

    expect(stderrSpy).toHaveBeenCalled();
    expect(loggedLines.length).toBeGreaterThanOrEqual(1);
    const joined = loggedLines.join('\n');
    for (const token of ['Sam Rivera', 'sam.rivera@example.com', '555-0199', 'Mia', 'Biscuit']) {
      expect(joined).not.toContain(token);
    }
  });
});
