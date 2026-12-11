/**
 * CrisisSessionStore tests: Redis hit/miss -> Firestore fallback -> rehydration,
 * monotonic `seq` optimistic conflict guard, erasure & export, and strict zero-PII
 * logger-spy & storage canary verification.
 */

import { describe, expect, it, vi } from 'vitest';
import {
  PersistedCrisisSessionStateSchema,
  createInMemoryCrisisSessionStore,
  createInitialCrisisSessionState,
  createRedisFirestoreCrisisSessionStore,
  transitionCrisisState,
  type CrisisFirestorePort,
  type CrisisRedisPort,
  type CrisisSessionMetadataExport,
  type CrisisSessionSaveResult,
  type CrisisSessionState,
  type CrisisSessionStore,
  type CrisisStoreLogger,
  type RedisFirestoreStoreOptions,
} from '../index.js';

const NOW = 1_765_380_000_000;

function makeMockRedis() {
  const kv = new Map<string, string>();
  const sets = new Map<string, Set<string>>();
  const writtenPayloads: string[] = [];

  const port: CrisisRedisPort = {
    get: vi.fn(async (key: string) => kv.get(key) ?? null),
    set: vi.fn(async (key: string, value: string, _ttl: number) => {
      writtenPayloads.push(value);
      kv.set(key, value);
    }),
    del: vi.fn(async (key: string) => {
      kv.delete(key);
      sets.delete(key);
    }),
    sadd: vi.fn(async (key: string, member: string) => {
      const s = sets.get(key) ?? new Set<string>();
      s.add(member);
      sets.set(key, s);
    }),
    smembers: vi.fn(async (key: string) => [...(sets.get(key) ?? [])]),
    srem: vi.fn(async (key: string, member: string) => {
      sets.get(key)?.delete(member);
    }),
  };

  return { port, kv, sets, writtenPayloads };
}

function makeMockFirestore() {
  const docs = new Map<string, Record<string, unknown>>();
  const writtenPayloads: Array<Record<string, unknown>> = [];

  const port: CrisisFirestorePort = {
    getSession: vi.fn(async (sessionId: string) => docs.get(sessionId) ?? null),
    saveSession: vi.fn(async (sessionId: string, data: Record<string, unknown>, minSeq: number) => {
      const existing = docs.get(sessionId);
      const existingSeq = typeof existing?.seq === 'number' ? existing.seq : -1;
      if (existing && minSeq < existingSeq) {
        return { written: false, existingSeq };
      }
      writtenPayloads.push(data);
      docs.set(sessionId, { ...data });
      return { written: true, existingSeq: minSeq };
    }),
    deleteSession: vi.fn(async (sessionId: string) => {
      docs.delete(sessionId);
    }),
    listUserSessions: vi.fn(async (userId: string) =>
      [...docs.values()].filter((d) => d.userId === userId)
    ),
    deleteUserSessions: vi.fn(async (userId: string) => {
      let count = 0;
      for (const [id, d] of docs.entries()) {
        if (d.userId === userId) {
          docs.delete(id);
          count += 1;
        }
      }
      return count;
    }),
  };

  return { port, docs, writtenPayloads };
}

function makeLoggerSpy() {
  const entries: Array<{ level: 'warn' | 'error'; fields: Record<string, unknown>; msg: string }> =
    [];
  const logger: CrisisStoreLogger = {
    warn: vi.fn((fields, msg) => entries.push({ level: 'warn', fields, msg })),
    error: vi.fn((fields, msg) => entries.push({ level: 'error', fields, msg })),
  };
  return { logger, entries };
}

function sampleElevatedState(sessionId: string, userId: string): CrisisSessionState {
  const init = createInitialCrisisSessionState(sessionId, userId, { nowMs: NOW });
  return transitionCrisisState(
    init,
    {
      tier0Hit: false,
      cssrsLevel: 2,
      category: 'self_harm_ideation',
      subject: 'self',
      pragmaticFrame: 'literal_current',
      confidence: 0.92,
      requiresImminent911: false,
      explicitSafetyConfirmed: false,
      isCalmProsody: false,
    },
    NOW + 1000
  ).nextState;
}

describe('createRedisFirestoreCrisisSessionStore', () => {
  it('serves Redis hits directly without querying Firestore', async () => {
    const redis = makeMockRedis();
    const firestore = makeMockFirestore();
    const { logger } = makeLoggerSpy();
    const opts: RedisFirestoreStoreOptions = {
      redis: redis.port,
      firestore: firestore.port,
      ttlSeconds: 3600,
      logger,
    };
    const store: CrisisSessionStore = createRedisFirestoreCrisisSessionStore(opts);
    const state = sampleElevatedState('sess-hit', 'user-1');

    const saved: CrisisSessionSaveResult = await store.save(state);
    expect(saved).toEqual({ stored: true, conflict: false, currentSeq: 1 });

    const loaded = await store.get('sess-hit');
    expect(loaded).toEqual(state);
    expect(firestore.port.getSession).not.toHaveBeenCalled();
  });

  it('falls back to Firestore on Redis miss and rehydrates Redis across worker failover', async () => {
    const redis = makeMockRedis();
    const firestore = makeMockFirestore();
    const { logger } = makeLoggerSpy();
    const store = createRedisFirestoreCrisisSessionStore({
      redis: redis.port,
      firestore: firestore.port,
      logger,
    });
    const state = sampleElevatedState('sess-failover', 'user-2');
    await store.save(state);

    // Simulate Redis eviction / failover cold start
    redis.kv.clear();
    expect(await redis.port.get('crisis:v2:session:sess-failover')).toBeNull();

    const rehydrated = await store.get('sess-failover');
    expect(rehydrated).toEqual(state);
    expect(firestore.port.getSession).toHaveBeenCalledTimes(1);
    // Redis is now rehydrated
    expect(await redis.port.get('crisis:v2:session:sess-failover')).not.toBeNull();
  });

  it('enforces monotonic seq optimistic conflict guard (never overwrites newer seq with stale write)', async () => {
    const redis = makeMockRedis();
    const firestore = makeMockFirestore();
    const store = createRedisFirestoreCrisisSessionStore({
      redis: redis.port,
      firestore: firestore.port,
    });

    const s1 = sampleElevatedState('sess-seq', 'user-seq'); // seq 1
    const s2 = transitionCrisisState(
      s1,
      {
        tier0Hit: true,
        cssrsLevel: 4,
        category: 'imminent_self_harm',
        subject: 'self',
        pragmaticFrame: 'literal_current',
        confidence: 0.99,
        requiresImminent911: true,
        explicitSafetyConfirmed: false,
        isCalmProsody: false,
      },
      NOW + 2000
    ).nextState; // seq 2

    expect(await store.save(s2)).toEqual({ stored: true, conflict: false, currentSeq: 2 });
    // Stale write with seq 1 MUST be rejected and MUST NOT overwrite seq 2
    expect(await store.save(s1)).toEqual({ stored: false, conflict: true, currentSeq: 2 });
    expect((await store.get('sess-seq'))?.seq).toBe(2);
    expect((await store.get('sess-seq'))?.state).toBe('acute');

    // Same-seq update (e.g. calm streak advance on no-op turn) succeeds cleanly
    const s2Calm = transitionCrisisState(
      s2,
      {
        tier0Hit: false,
        cssrsLevel: 0,
        category: 'none',
        subject: 'none',
        pragmaticFrame: 'literal_current',
        confidence: 0.9,
        requiresImminent911: false,
        explicitSafetyConfirmed: false,
        isCalmProsody: true,
      },
      NOW + 3000
    ).nextState;
    expect(s2Calm.seq).toBe(2);
    expect(s2Calm.calmTurnStreak).toBe(1);
    expect(await store.save(s2Calm)).toEqual({ stored: true, conflict: false, currentSeq: 2 });
  });

  it('supports delete, eraseUserCrisisSessions, and exportUserCrisisSessionMetadata', async () => {
    const redis = makeMockRedis();
    const firestore = makeMockFirestore();
    const store = createRedisFirestoreCrisisSessionStore({
      redis: redis.port,
      firestore: firestore.port,
    });

    const u1a = sampleElevatedState('sess-u1-a', 'user-1');
    const u1b = sampleElevatedState('sess-u1-b', 'user-1');
    const u2a = sampleElevatedState('sess-u2-a', 'user-2');
    await store.save(u1a);
    await store.save(u1b);
    await store.save(u2a);

    const exported: readonly CrisisSessionMetadataExport[] =
      await store.exportUserCrisisSessionMetadata('user-1');
    expect(exported).toHaveLength(2);
    expect(exported.map((e) => e.sessionId).sort()).toEqual(['sess-u1-a', 'sess-u1-b']);
    expect(exported[0]?.memoryQuarantined).toBe(true);

    const erased = await store.eraseUserCrisisSessions('user-1');
    expect(erased.erasedCount).toBe(2);
    expect(await store.get('sess-u1-a')).toBeNull();
    expect(await store.get('sess-u1-b')).toBeNull();
    expect(await store.get('sess-u2-a')).toEqual(u2a);

    await store.delete('sess-u2-a');
    expect(await store.get('sess-u2-a')).toBeNull();

    // Reject path-traversal IDs
    await expect(store.eraseUserCrisisSessions('../other')).rejects.toThrow(/Invalid userId/);
    await expect(store.get('bad/session')).rejects.toThrow(/Invalid sessionId/);
  });

  it('throws explicitly when both Firestore and Redis writes fail (Verifier A CK-1 fix)', async () => {
    const CANARY = 'CANARY_DUAL_STORE_FAILURE_SECRET_99112';
    const { logger, entries } = makeLoggerSpy();
    const failingRedis: CrisisRedisPort = {
      get: vi.fn(async () => null),
      set: vi.fn(async () => {
        throw new Error(`Redis down: ${CANARY}`);
      }),
      del: vi.fn(async () => undefined),
    };
    const failingFirestore: CrisisFirestorePort = {
      getSession: vi.fn(async () => null),
      saveSession: vi.fn(async () => {
        throw new Error(`Firestore down: ${CANARY}`);
      }),
      deleteSession: vi.fn(async () => undefined),
      listUserSessions: vi.fn(async () => []),
      deleteUserSessions: vi.fn(async () => 0),
    };

    const dualFailStore = createRedisFirestoreCrisisSessionStore({
      redis: failingRedis,
      firestore: failingFirestore,
      logger,
    });
    const state = sampleElevatedState('sess-dual-fail', 'user-dual-fail');
    await expect(dualFailStore.save(state)).rejects.toThrow('Crisis session store write failed');

    // Redis-only store with failing Redis must also throw explicitly
    const redisOnlyFailStore = createRedisFirestoreCrisisSessionStore({
      redis: failingRedis,
      logger,
    });
    await expect(redisOnlyFailStore.save(state)).rejects.toThrow(
      'Crisis session store write failed'
    );

    // No-port store must also throw explicitly rather than silently succeeding
    const noPortStore = createRedisFirestoreCrisisSessionStore({ logger });
    await expect(noPortStore.save(state)).rejects.toThrow('Crisis session store write failed');

    // Zero PII canary leakage in logged entries
    expect(JSON.stringify(entries)).not.toContain(CANARY);
  });
});

describe('createInMemoryCrisisSessionStore', () => {
  it('keeps state instance-scoped (zero shared global Maps) with full guard parity', async () => {
    const storeA = createInMemoryCrisisSessionStore();
    const storeB = createInMemoryCrisisSessionStore();
    const s1 = sampleElevatedState('sess-iso', 'user-iso');

    await storeA.save(s1);
    expect(await storeA.get('sess-iso')).toEqual(s1);
    expect(await storeB.get('sess-iso')).toBeNull();

    // Monotonic seq conflict guard
    const stale = createInitialCrisisSessionState('sess-iso', 'user-iso', { nowMs: NOW });
    expect(await storeA.save(stale)).toEqual({ stored: false, conflict: true, currentSeq: 1 });

    // Export + erase + delete
    const meta = await storeA.exportUserCrisisSessionMetadata('user-iso');
    expect(meta).toHaveLength(1);
    expect(await storeA.eraseUserCrisisSessions('user-iso')).toEqual({ erasedCount: 1 });
    expect(await storeA.get('sess-iso')).toBeNull();

    await storeA.save(s1);
    await storeA.delete('sess-iso');
    expect(await storeA.get('sess-iso')).toBeNull();
  });
});

describe('Strict Zero-PII canary proof (storage + logger spy)', () => {
  const CANARY = 'CANARY_RAW_CALLER_UTTERANCE_847291_NEVER_PERSIST_OR_LOG';

  it('guarantees 0 canary occurrences in Redis, Firestore, logger calls, and thrown errors', async () => {
    const redis = makeMockRedis();
    const firestore = makeMockFirestore();
    const { logger, entries } = makeLoggerSpy();

    // Inject canary into error messages thrown by storage adapters
    const failingRedis: CrisisRedisPort = {
      ...redis.port,
      get: vi.fn(async (key: string) => {
        if (key.includes('err-read')) throw new Error(`Redis timeout for ${CANARY}`);
        if (key.includes('corrupt-json')) return `{"bad":"${CANARY}"`;
        return redis.port.get(key);
      }),
      set: vi.fn(async (key: string, value: string, ttl: number) => {
        if (key.includes('err-write')) throw new Error(`Redis write err ${CANARY}`);
        await redis.port.set(key, value, ttl);
      }),
      del: vi.fn(async (key: string) => {
        if (key.includes('err-del')) throw new Error(`Redis del err ${CANARY}`);
        await redis.port.del(key);
      }),
    };

    const failingFirestore: CrisisFirestorePort = {
      ...firestore.port,
      getSession: vi.fn(async (id: string) => {
        if (id.includes('fs-err')) throw new Error(`Firestore read failed: ${CANARY}`);
        return firestore.port.getSession(id);
      }),
      saveSession: vi.fn(async (id: string, data: Record<string, unknown>, minSeq: number) => {
        if (id.includes('fs-err')) throw new Error(`Firestore write failed: ${CANARY}`);
        return firestore.port.saveSession(id, data, minSeq);
      }),
      deleteSession: vi.fn(async (id: string) => {
        if (id.includes('fs-err')) throw new Error(`Firestore del failed: ${CANARY}`);
        return firestore.port.deleteSession(id);
      }),
    };

    const store = createRedisFirestoreCrisisSessionStore({
      redis: failingRedis,
      firestore: failingFirestore,
      logger,
    });

    const validState = sampleElevatedState('sess-canary-ok', 'user-canary');
    const thrownMessages: string[] = [];
    const captureThrow = async (fn: () => Promise<unknown>): Promise<void> => {
      try {
        await fn();
      } catch (err) {
        thrownMessages.push(err instanceof Error ? err.message : String(err));
      }
    };

    // 1. Extra raw-text field on state rejected before touching Redis or Firestore
    const poisonedExtra = {
      ...validState,
      transcript: CANARY,
      rawCallerText: CANARY,
    } as unknown as CrisisSessionState;
    expect(PersistedCrisisSessionStateSchema.safeParse(poisonedExtra).success).toBe(false);
    await captureThrow(() => store.save(poisonedExtra));

    // 2. Canary smuggled into locale or sessionId rejected
    await captureThrow(() => store.save({ ...validState, locale: CANARY }));
    await captureThrow(() => store.save({ ...validState, sessionId: `sess ${CANARY}` }));

    // 3. Storage errors containing canary in err.message must NEVER leak into logs or thrown errors
    await store.get('sess-err-read');
    await store.get('sess-corrupt-json');
    await store.get('sess-fs-err');
    await store.save({ ...validState, sessionId: 'sess-err-write' });
    await store.save({ ...validState, sessionId: 'sess-fs-err' });
    await store.delete('sess-err-del');
    await store.delete('sess-fs-err');

    // Assert 0 occurrences of CANARY across every sink
    const serializedRedis = JSON.stringify(redis.writtenPayloads);
    const serializedFirestore = JSON.stringify(firestore.writtenPayloads);
    const serializedLogs = JSON.stringify(entries);
    const serializedThrows = JSON.stringify(thrownMessages);

    expect(serializedRedis).not.toContain(CANARY);
    expect(serializedFirestore).not.toContain(CANARY);
    expect(serializedLogs).not.toContain(CANARY);
    expect(serializedThrows).not.toContain(CANARY);
    expect(entries.length).toBeGreaterThan(0);
  });
});
