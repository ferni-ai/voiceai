import { describe, expect, it } from 'vitest';

import { getDistributedMetricsStore } from '../distributed-metrics-store.js';

function makeFakeBackend() {
  const store = new Map<string, unknown>();
  return {
    store,
    async get<T>(key: string): Promise<T | null> {
      return (store.get(key) as T | undefined) ?? null;
    },
    async set<T>(key: string, value: T): Promise<void> {
      store.set(key, value);
    },
  };
}

describe('DistributedMetricsStore', () => {
  it('stays strictly process-local when DISTRIBUTED_METRICS_REDIS is off', async () => {
    const backend = makeFakeBackend();
    const store = getDistributedMetricsStore({
      backend,
      env: { DISTRIBUTED_METRICS_REDIS: 'off' },
    });

    store.incrementCounter('routing', 'fast_path', 2);
    store.recordSample('routing', { latencyMs: 42 });

    expect(backend.store.size).toBe(0);
    expect(await store.readCounters('routing')).toEqual({ fast_path: 2 });
    expect(await store.readSamples('routing')).toEqual([{ latencyMs: 42 }]);
  });

  it('replicates counters and bounded samples across replicas when flag is on', async () => {
    const sharedBackend = makeFakeBackend();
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

    const tick = (ms: number): Promise<void> =>
      new Promise((resolve) => {
        setTimeout(resolve, ms);
      });

    replicaA.incrementCounter('dora', 'deployments', 1);
    await tick(10);
    replicaB.incrementCounter('dora', 'deployments', 1);
    await tick(10);

    expect(await replicaA.readCounters('dora')).toEqual({ deployments: 2 });
    expect(await replicaB.readCounters('dora')).toEqual({ deployments: 2 });

    for (const ms of [10, 20, 30, 40]) {
      replicaA.recordSample('speech', { ms });
      // eslint-disable-next-line no-await-in-loop
      await tick(5);
    }

    expect(await replicaB.readSamples('speech')).toEqual([{ ms: 20 }, { ms: 30 }, { ms: 40 }]);
  });

  it('falls back cleanly to local state when Redis throws', async () => {
    const failingBackend = {
      async get(): Promise<never> {
        throw new Error('ECONNREFUSED');
      },
      async set(): Promise<void> {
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
