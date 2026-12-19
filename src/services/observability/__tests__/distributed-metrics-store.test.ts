import { describe, expect, it } from 'vitest';

import {
  getDistributedMetricsStore,
  type DistributedMetricsBackend,
} from '../distributed-metrics-store.js';

function makeAtomicFakeBackend(delayMs = 0) {
  const counters = new Map<string, number>();
  const lists = new Map<string, unknown[]>();
  const wait = (): Promise<void> =>
    delayMs > 0
      ? new Promise((resolve) => {
          setTimeout(resolve, delayMs);
        })
      : Promise.resolve();

  const backend: DistributedMetricsBackend & {
    counters: Map<string, number>;
    lists: Map<string, unknown[]>;
  } = {
    counters,
    lists,
    async incrementCounter(key: string, delta: number): Promise<number> {
      await wait();
      const next = (counters.get(key) ?? 0) + delta;
      counters.set(key, next);
      return next;
    },
    async readCountersByPrefix(prefix: string): Promise<Record<string, number> | null> {
      await wait();
      const out: Record<string, number> = {};
      for (const [k, v] of counters.entries()) {
        if (k.startsWith(prefix)) {
          out[k.slice(prefix.length)] = v;
        }
      }
      return Object.keys(out).length > 0 ? out : null;
    },
    async appendSample<T>(key: string, sample: T, maxSamples: number): Promise<void> {
      await wait();
      const existing = lists.get(key) ?? [];
      existing.push(sample);
      if (existing.length > maxSamples) {
        existing.splice(0, existing.length - maxSamples);
      }
      lists.set(key, existing);
    },
    async readSamples<T>(key: string): Promise<T[] | null> {
      await wait();
      const existing = lists.get(key) as T[] | undefined;
      return existing && existing.length > 0 ? [...existing] : null;
    },
  };
  return backend;
}

describe('DistributedMetricsStore', () => {
  it('stays strictly process-local when DISTRIBUTED_METRICS_REDIS is off', async () => {
    const backend = makeAtomicFakeBackend();
    const store = getDistributedMetricsStore({
      backend,
      env: { DISTRIBUTED_METRICS_REDIS: 'off' },
    });

    store.incrementCounter('routing', 'fast_path', 2);
    store.recordSample('routing', { latencyMs: 42 });

    expect(backend.counters.size).toBe(0);
    expect(backend.lists.size).toBe(0);
    expect(await store.readCounters('routing')).toEqual({ fast_path: 2 });
    expect(await store.readSamples('routing')).toEqual([{ latencyMs: 42 }]);
  });

  it('preserves every overlapping increment and bounded sample across concurrent replicas', async () => {
    // Artificial async latency ensures any non-atomic read-modify-write loses updates
    const sharedBackend = makeAtomicFakeBackend(5);
    const replicaA = getDistributedMetricsStore({
      backend: sharedBackend,
      maxSamples: 3,
      env: { DISTRIBUTED_METRICS_REDIS: 'on' },
    });
    const replicaB = getDistributedMetricsStore({
      backend: sharedBackend,
      maxSamples: 3,
      env: { DISTRIBUTED_METRICS_REDIS: 'on' },
    });

    // Fire 10 overlapping increments per replica with zero awaiting between calls
    for (let i = 0; i < 10; i += 1) {
      replicaA.incrementCounter('dora', 'deployments', 1);
      replicaB.incrementCounter('dora', 'deployments', 1);
    }

    // Fire 6 overlapping samples without awaiting between calls
    for (const ms of [10, 20, 30, 40, 50, 60]) {
      replicaA.recordSample('speech', { ms });
    }

    await new Promise<void>((resolve) => {
      setTimeout(resolve, 40);
    });

    expect(await replicaA.readCounters('dora')).toEqual({ deployments: 20 });
    expect(await replicaB.readCounters('dora')).toEqual({ deployments: 20 });
    expect(await replicaB.readSamples('speech')).toEqual([{ ms: 40 }, { ms: 50 }, { ms: 60 }]);
  });

  it('falls back cleanly to local state when Redis throws', async () => {
    const failingBackend: DistributedMetricsBackend = {
      async incrementCounter(): Promise<never> {
        throw new Error('ECONNREFUSED');
      },
      async readCountersByPrefix(): Promise<never> {
        throw new Error('ECONNREFUSED');
      },
      async appendSample(): Promise<never> {
        throw new Error('ECONNREFUSED');
      },
      async readSamples(): Promise<never> {
        throw new Error('ECONNREFUSED');
      },
    };
    const store = getDistributedMetricsStore({
      backend: failingBackend,
      env: { DISTRIBUTED_METRICS_REDIS: 'on' },
    });

    store.incrementCounter('speech', 'turns', 3);
    store.recordSample('speech', { turn: 1 });
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 10);
    });

    expect(await store.readCounters('speech')).toEqual({ turns: 3 });
    expect(await store.readSamples('speech')).toEqual([{ turn: 1 }]);
  });
});
