/**
 * Redis-backed distributed metrics store for multi-replica Cloud Run & LiveKit workers.
 *
 * Replaces single-process RAM assumptions for fleet metrics (DORA, FTIS routing,
 * speech metrics, observability counters) behind `DISTRIBUTED_METRICS_REDIS=on`.
 * Uses atomic Redis operations (`INCR` per metric key, `RPUSH` + `LTRIM` for rolling
 * samples) so concurrent replicas never suffer lost updates. Always maintains a local
 * fallback mirror and never throws into request/call hot paths.
 *
 * @module services/observability/distributed-metrics-store
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { getRedisCache } from '../../memory/redis-cache.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'distributed-metrics-store' });

const DEFAULT_TTL_SECONDS = 24 * 60 * 60;
const DEFAULT_MAX_SAMPLES = 500;
const KEY_PREFIX = 'ferni:metrics:v1:';

export interface DistributedMetricsBackend {
  incrementCounter: (key: string, delta: number, ttlSeconds: number) => Promise<number>;
  readCountersByPrefix: (prefix: string) => Promise<Record<string, number> | null>;
  appendSample: <T>(
    key: string,
    sample: T,
    maxSamples: number,
    ttlSeconds: number
  ) => Promise<void>;
  readSamples: <T>(key: string) => Promise<T[] | null>;
}

interface DistributedMetricsOptions {
  readonly backend?: DistributedMetricsBackend | null;
  readonly ttlSeconds?: number;
  readonly maxSamples?: number;
  readonly env?: Env;
}

class RedisCacheBackendAdapter implements DistributedMetricsBackend {
  async incrementCounter(key: string, delta: number, ttlSeconds: number): Promise<number> {
    const cache = getRedisCache();
    if (!cache.isConnected()) return 0;
    const steps = Math.max(1, Math.trunc(delta));
    let latest = 0;
    for (let i = 0; i < steps; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      latest = await cache.incr(key);
    }
    await cache.expire(key, ttlSeconds);
    return latest;
  }

  async readCountersByPrefix(prefix: string): Promise<Record<string, number> | null> {
    const cache = getRedisCache();
    const client = cache.getClient();
    if (!cache.isConnected() || !client) return null;
    const keys = await client.keys(`${prefix}*`);
    if (keys.length === 0) return null;
    const entries = await Promise.all(
      keys.map(async (fullKey) => {
        const raw = await client.get(fullKey);
        const metric = fullKey.slice(prefix.length);
        return [metric, Number(raw ?? 0)] as const;
      })
    );
    return Object.fromEntries(entries);
  }

  async appendSample<T>(
    key: string,
    sample: T,
    maxSamples: number,
    ttlSeconds: number
  ): Promise<void> {
    const cache = getRedisCache();
    const client = cache.getClient();
    if (!cache.isConnected() || !client) return;
    await client.rpush(key, JSON.stringify(sample));
    await client.ltrim(key, -maxSamples, -1);
    await client.expire(key, ttlSeconds);
  }

  async readSamples<T>(key: string): Promise<T[] | null> {
    const cache = getRedisCache();
    const client = cache.getClient();
    if (!cache.isConnected() || !client) return null;
    const rawItems = await client.lrange(key, 0, -1);
    if (rawItems.length === 0) return null;
    return rawItems.map((item) => JSON.parse(item) as T);
  }
}

class DistributedMetricsStore {
  private readonly counters = new Map<string, Map<string, number>>();
  private readonly samples = new Map<string, unknown[]>();
  private readonly backend: DistributedMetricsBackend;
  private readonly ttlSeconds: number;
  private readonly maxSamples: number;
  private readonly env?: Env;

  constructor(options: DistributedMetricsOptions = {}) {
    this.backend = options.backend ?? new RedisCacheBackendAdapter();
    this.ttlSeconds = options.ttlSeconds ?? DEFAULT_TTL_SECONDS;
    this.maxSamples = options.maxSamples ?? DEFAULT_MAX_SAMPLES;
    this.env = options.env;
  }

  isDistributedEnabled(env: Env = this.env ?? process.env): boolean {
    return flagOn('DISTRIBUTED_METRICS_REDIS', env);
  }

  /**
   * Increment a named counter within a namespace locally and asynchronously
   * replicate the delta via atomic Redis `INCR` when `DISTRIBUTED_METRICS_REDIS=on`.
   */
  incrementCounter(namespace: string, metric: string, delta = 1): number {
    let nsMap = this.counters.get(namespace);
    if (!nsMap) {
      nsMap = new Map();
      this.counters.set(namespace, nsMap);
    }
    const next = (nsMap.get(metric) ?? 0) + delta;
    nsMap.set(metric, next);

    if (this.isDistributedEnabled()) {
      void this.replicateCounter(namespace, metric, delta);
    }
    return next;
  }

  /**
   * Append a bounded sample entry to a rolling window locally and replicate
   * asynchronously via atomic Redis `RPUSH` + `LTRIM` when `DISTRIBUTED_METRICS_REDIS=on`.
   */
  recordSample<T>(namespace: string, sample: T): void {
    const list = this.samples.get(namespace) ?? [];
    list.push(sample);
    if (list.length > this.maxSamples) {
      list.splice(0, list.length - this.maxSamples);
    }
    this.samples.set(namespace, list);

    if (this.isDistributedEnabled()) {
      void this.replicateSample(namespace, sample);
    }
  }

  /**
   * Read fleet-wide counters (Redis when enabled & reachable, else local map).
   */
  async readCounters(namespace: string): Promise<Record<string, number>> {
    const local = Object.fromEntries(this.counters.get(namespace)?.entries() ?? []);
    if (!this.isDistributedEnabled()) {
      return local;
    }
    try {
      const remote = await this.backend.readCountersByPrefix(`${KEY_PREFIX}counter:${namespace}:`);
      return remote ?? local;
    } catch (err) {
      log.debug({ namespace, err: String(err) }, 'Redis counter read fallback to local');
      return local;
    }
  }

  /**
   * Read fleet-wide rolling samples (Redis when enabled & reachable, else local list).
   */
  async readSamples<T>(namespace: string): Promise<T[]> {
    const local = (this.samples.get(namespace) ?? []) as T[];
    if (!this.isDistributedEnabled()) {
      return [...local];
    }
    try {
      const remote = await this.backend.readSamples<T>(`${KEY_PREFIX}samples:${namespace}`);
      return remote ?? [...local];
    } catch (err) {
      log.debug({ namespace, err: String(err) }, 'Redis sample read fallback to local');
      return [...local];
    }
  }

  clearNamespace(namespace: string): void {
    this.counters.delete(namespace);
    this.samples.delete(namespace);
  }

  private async replicateCounter(namespace: string, metric: string, delta: number): Promise<void> {
    const key = `${KEY_PREFIX}counter:${namespace}:${metric}`;
    try {
      await this.backend.incrementCounter(key, delta, this.ttlSeconds);
    } catch (err) {
      log.debug({ namespace, metric, err: String(err) }, 'Redis counter replication skipped');
    }
  }

  private async replicateSample<T>(namespace: string, sample: T): Promise<void> {
    const key = `${KEY_PREFIX}samples:${namespace}`;
    try {
      await this.backend.appendSample(key, sample, this.maxSamples, this.ttlSeconds);
    } catch (err) {
      log.debug({ namespace, err: String(err) }, 'Redis sample replication skipped');
    }
  }
}

let sharedStore: DistributedMetricsStore | null = null;

export function getDistributedMetricsStore(
  options?: DistributedMetricsOptions
): DistributedMetricsStore {
  if (options) {
    return new DistributedMetricsStore(options);
  }
  sharedStore ??= new DistributedMetricsStore();
  return sharedStore;
}
