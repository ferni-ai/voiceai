import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FlagName } from '../../../config/flag-manifest.js';
import * as firestoreUtils from '../../../utils/firestore-utils.js';

vi.unmock('../../../utils/safe-logger.js');
import {
  buildRolloutRoomAttributes,
  computeUserBucket,
  createCohortRolloutEngine,
  createFirestoreRolloutConfigStore,
  isUserInRing,
  nextRolloutRing,
  previousRolloutRing,
  RING_PERCENT,
  ROLLOUT_RINGS,
  type FlagRolloutConfig,
  type LiveKitRoomAttributeSink,
  type RolloutConfigStore,
  type RolloutRing,
} from '../cohort-rollout-engine.js';

const TEST_FLAG: FlagName = 'STYLE_PROFILE';
const SECOND_FLAG: FlagName = 'THEORY_OF_MIND';

function createInMemoryStore(initial: FlagRolloutConfig[] = []): RolloutConfigStore & {
  reads: number;
  writes: number;
} {
  const configs = new Map<FlagName, FlagRolloutConfig>();
  for (const cfg of initial) configs.set(cfg.flagName, cfg);
  let globalKill = false;
  const store = {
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

describe('cohort-rollout-engine', () => {
  it('computes deterministic sha256(userId + flagName) buckets in [0, 100)', () => {
    const userId = 'caller-sam-rivera-01';
    const expectedDigest = createHash('sha256')
      .update(userId + TEST_FLAG, 'utf8')
      .digest();
    const expectedBucket = (expectedDigest.readUInt32BE(0) % 10_000) / 100;

    const first = computeUserBucket(userId, TEST_FLAG);
    const second = computeUserBucket(userId, TEST_FLAG);

    expect(first).toBe(expectedBucket);
    expect(second).toBe(first);
    expect(computeUserBucket(userId, SECOND_FLAG)).not.toBe(first);

    const sampled = Array.from({ length: 200 }, (_, i) =>
      computeUserBucket(`sample-user-${i}`, TEST_FLAG)
    );
    expect(sampled.some((b) => b < 10)).toBe(true);
    expect(sampled.some((b) => b >= 90)).toBe(true);
    expect(sampled.every((b) => b < 100)).toBe(true);
  });

  it('enforces strict ring monotonicity across off -> owner -> 5% -> 25% -> 100%', () => {
    const owners = ['owner-mia-01', 'owner-sam-02'];
    const users = [...owners, ...Array.from({ length: 500 }, (_, i) => `user-biscuit-${i}`)];

    for (const userId of users) {
      let seenIncluded = false;
      for (const ring of ROLLOUT_RINGS) {
        const included = isUserInRing(userId, TEST_FLAG, ring, owners);
        if (seenIncluded) {
          expect(included, `${userId} must not drop out at ring ${ring}`).toBe(true);
        }
        if (included) seenIncluded = true;
      }
      expect(seenIncluded).toBe(true);
    }

    expect(RING_PERCENT).toEqual({ off: 0, owner: 0, '5%': 5, '25%': 25, '100%': 100 });
    expect(nextRolloutRing('off')).toBe('owner');
    expect(nextRolloutRing('owner')).toBe('5%');
    expect(nextRolloutRing('5%')).toBe('25%');
    expect(nextRolloutRing('25%')).toBe('100%');
    expect(nextRolloutRing('100%')).toBeNull();
    expect(previousRolloutRing('100%')).toBe('25%');
    expect(previousRolloutRing('off')).toBe('off');
  });

  it('preserves byte-identical flag-off parity when COHORT_ROLLOUT_ENGINE is off', async () => {
    const store = createInMemoryStore([
      {
        flagName: TEST_FLAG,
        ring: '100%',
        killed: false,
        ownerUserIds: ['owner-sam-01'],
        updatedAtMs: 1_000,
        version: 3,
      },
    ]);
    const sinkCalls: Array<Record<string, string>> = [];
    const sink: LiveKitRoomAttributeSink = {
      async setAttributes(attrs): Promise<void> {
        sinkCalls.push(attrs);
      },
    };
    const engine = createCohortRolloutEngine(store);
    const baseEnv: NodeJS.ProcessEnv = {
      COHORT_ROLLOUT_ENGINE: 'off',
      [TEST_FLAG]: 'off',
      [SECOND_FLAG]: 'on',
    };

    const offDecision = await engine.evaluateFlag('owner-sam-01', TEST_FLAG, baseEnv);
    const onDecision = await engine.evaluateFlag('owner-sam-01', SECOND_FLAG, baseEnv);
    const mergedEnv = await engine.applyRolloutToEnv(
      'owner-sam-01',
      [TEST_FLAG, SECOND_FLAG],
      baseEnv
    );
    const synced = await engine.syncRoomAttributes(sink, [offDecision], 3, baseEnv);

    expect(offDecision.source).toBe('flag_off');
    expect(offDecision.enabled).toBe(false);
    expect(onDecision.source).toBe('flag_off');
    expect(onDecision.enabled).toBe(true);
    expect(mergedEnv).toEqual(baseEnv);
    expect(synced).toBe(false);
    expect(store.reads).toBe(0);
    expect(store.writes).toBe(0);
    expect(sinkCalls).toHaveLength(0);
  });

  it('fails closed on global kill switch, per-flag kill switch, and store errors', async () => {
    const store = createInMemoryStore([
      {
        flagName: TEST_FLAG,
        ring: '100%',
        killed: false,
        ownerUserIds: ['owner-sam-01'],
        updatedAtMs: 1_000,
        version: 1,
      },
      {
        flagName: SECOND_FLAG,
        ring: '100%',
        killed: true,
        ownerUserIds: ['owner-sam-01'],
        updatedAtMs: 1_000,
        version: 2,
        reason: 'manual_stop',
      },
    ]);
    const engine = createCohortRolloutEngine(store);
    const envOn: NodeJS.ProcessEnv = {
      COHORT_ROLLOUT_ENGINE: 'on',
      [TEST_FLAG]: 'on',
      [SECOND_FLAG]: 'on',
    };

    const perFlagKill = await engine.evaluateFlag('owner-sam-01', SECOND_FLAG, envOn);
    expect(perFlagKill.enabled).toBe(false);
    expect(perFlagKill.source).toBe('kill_switch');
    expect(perFlagKill.reason).toBe('manual_stop');

    await store.setGlobalKillSwitch(true, 'incident_halt', 2_000);
    const globalKill = await engine.evaluateFlag('owner-sam-01', TEST_FLAG, envOn);
    expect(globalKill.enabled).toBe(false);
    expect(globalKill.source).toBe('kill_switch');
    expect(globalKill.reason).toBe('global_kill_switch');

    const brokenStore: RolloutConfigStore = {
      async getFlagConfig(): Promise<FlagRolloutConfig | null> {
        throw new Error('firestore_unavailable');
      },
      async setFlagConfig(): Promise<void> {},
      async isGlobalKillSwitchActive(): Promise<boolean> {
        throw new Error('firestore_unavailable');
      },
      async setGlobalKillSwitch(): Promise<void> {},
    };
    const brokenEngine = createCohortRolloutEngine(brokenStore);
    const storeErr = await brokenEngine.evaluateFlag('owner-sam-01', TEST_FLAG, envOn);
    expect(storeErr.enabled).toBe(false);
    expect(storeErr.source).toBe('kill_switch');
    expect(storeErr.reason).toBe('store_error_fail_closed');
  });

  it('ramps dynamically via store and syncs LiveKit room attributes without redeploy', async () => {
    const store = createInMemoryStore([
      {
        flagName: TEST_FLAG,
        ring: 'owner',
        killed: false,
        ownerUserIds: ['owner-mia'],
        updatedAtMs: 1_000,
        version: 1,
      },
    ]);
    const engine = createCohortRolloutEngine(store);
    const envOn: NodeJS.ProcessEnv = { COHORT_ROLLOUT_ENGINE: 'on', [TEST_FLAG]: 'off' };

    const beforeRamp = await engine.evaluateFlag('caller-sam-non-owner', TEST_FLAG, envOn);
    expect(beforeRamp.enabled).toBe(false);

    await store.setFlagConfig({
      flagName: TEST_FLAG,
      ring: '100%',
      killed: false,
      ownerUserIds: ['owner-mia'],
      updatedAtMs: 2_000,
      version: 2,
    });
    const afterRamp = await engine.evaluateFlag('caller-sam-non-owner', TEST_FLAG, envOn);
    expect(afterRamp.enabled).toBe(true);

    const appliedEnv = await engine.applyRolloutToEnv(
      'caller-sam-non-owner',
      [TEST_FLAG, SECOND_FLAG],
      envOn
    );
    expect(appliedEnv[TEST_FLAG]).toBe('on');
    expect(appliedEnv[SECOND_FLAG]).toBeUndefined();

    const captured: Array<Record<string, string>> = [];
    const synced = await engine.syncRoomAttributes(
      {
        async setAttributes(attrs): Promise<void> {
          captured.push(attrs);
        },
      },
      [afterRamp],
      2,
      envOn
    );
    expect(synced).toBe(true);
    expect(captured[0]).toEqual(buildRolloutRoomAttributes([afterRamp], 2));
    expect(captured[0]['ferni.rollout.v']).toBe('2');
    expect(captured[0]['ferni.rollout.killed']).toBe('false');
  });

  it('round-trips flag configs and global kill switch through safeSet and handles invalid/missing/null db', async () => {
    const docs = new Map<string, Record<string, unknown>>();
    const fakeDb = {
      collection: (name: string) => ({
        doc: (id: string) => {
          const path = `${name}/${id}`;
          return {
            path,
            async get(): Promise<{
              exists: boolean;
              data: () => Record<string, unknown> | undefined;
            }> {
              const value = docs.get(path);
              return { exists: value !== undefined, data: () => value };
            },
            async set(data: Record<string, unknown>): Promise<void> {
              docs.set(path, { ...data });
            },
          };
        },
      }),
    };
    const dbSpy = vi.spyOn(firestoreUtils, 'getFirestoreDb').mockReturnValue(fakeDb as never);
    const firestoreStore = createFirestoreRolloutConfigStore('cohort_rollout_configs_test');

    expect(await firestoreStore.getFlagConfig(TEST_FLAG)).toBeNull();
    expect(await firestoreStore.isGlobalKillSwitchActive()).toBe(false);

    const written: FlagRolloutConfig = {
      flagName: TEST_FLAG,
      ring: '25%',
      killed: false,
      ownerUserIds: ['owner-mia'],
      updatedAtMs: 5_000,
      version: 3,
    };
    await firestoreStore.setFlagConfig(written);
    expect(docs.get(`cohort_rollout_configs_test/${TEST_FLAG}`)).toEqual({
      ...written,
      reason: '',
    });
    expect(await firestoreStore.getFlagConfig(TEST_FLAG)).toEqual({
      ...written,
      reason: '',
    });

    docs.set(`cohort_rollout_configs_test/${SECOND_FLAG}`, { ring: 'invalid-ring', killed: false });
    expect(await firestoreStore.getFlagConfig(SECOND_FLAG)).toBeNull();

    await firestoreStore.setGlobalKillSwitch(true, 'slo_emergency', 9_001);
    expect(docs.get('cohort_rollout_configs_test/__global_kill_switch__')).toEqual({
      active: true,
      reason: 'slo_emergency',
      updatedAtMs: 9_001,
    });
    expect(await firestoreStore.isGlobalKillSwitchActive()).toBe(true);

    await firestoreStore.setGlobalKillSwitch(false, 'recovered', 9_002);
    expect(docs.get('cohort_rollout_configs_test/__global_kill_switch__')).toEqual({
      active: false,
      reason: 'recovered',
      updatedAtMs: 9_002,
    });
    expect(await firestoreStore.isGlobalKillSwitchActive()).toBe(false);

    dbSpy.mockReturnValue(null);
    await expect(firestoreStore.getFlagConfig(TEST_FLAG)).rejects.toThrow('firestore_unavailable');
    await expect(firestoreStore.setFlagConfig(written)).rejects.toThrow('firestore_unavailable');
    await expect(firestoreStore.isGlobalKillSwitchActive()).rejects.toThrow(
      'firestore_unavailable'
    );
    await expect(firestoreStore.setGlobalKillSwitch(true, 'down', 9_003)).rejects.toThrow(
      'firestore_unavailable'
    );

    const failClosedResult = await createCohortRolloutEngine(firestoreStore).evaluateFlag(
      'owner-mia',
      TEST_FLAG,
      { COHORT_ROLLOUT_ENGINE: 'on', [TEST_FLAG]: 'on' }
    );
    expect(failClosedResult.enabled).toBe(false);
    expect(failClosedResult.source).toBe('kill_switch');
    expect(failClosedResult.reason).toBe('store_error_fail_closed');
  });

  it('logs structured events with >= 1 real log call and zero leaked PII tokens', async () => {
    const store = createInMemoryStore([
      {
        flagName: TEST_FLAG,
        ring: '25%' as RolloutRing,
        killed: false,
        ownerUserIds: ['Sam Rivera <sam.rivera@example.com> 555-0142 Mia Biscuit'],
        updatedAtMs: 1_000,
        version: 7,
      },
    ]);
    const engine = createCohortRolloutEngine(store);
    const piiUserId = 'Sam Rivera <sam.rivera@example.com> 555-0142 Mia Biscuit';
    const loggedLines: string[] = [];
    const stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      loggedLines.push(String(chunk));
      return true;
    });

    await engine.evaluateFlag(piiUserId, TEST_FLAG, { COHORT_ROLLOUT_ENGINE: 'on' });

    expect(stderrSpy).toHaveBeenCalled();
    expect(loggedLines.length).toBeGreaterThanOrEqual(1);
    const joined = loggedLines.join('\n');
    for (const piiToken of [
      piiUserId,
      'Sam Rivera',
      'sam.rivera@example.com',
      '555-0142',
      'Mia',
      'Biscuit',
    ]) {
      expect(joined).not.toContain(piiToken);
    }
  });
});
