/**
 * Redis-backed distributed metrics store for multi-replica Cloud Run & LiveKit workers.
 *
 * Replaces single-process RAM assumptions for fleet metrics (DORA, FTIS routing,
 * speech metrics, observability counters) behind `DISTRIBUTED_METRICS_REDIS=on`.
 * Always maintains a local fallback mirror and never throws into request/call hot paths.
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

interface DistributedMetricsBackend {
  get<T>(key: string): Promise<T | null>;
  set<T>(key: string, value: T, ttlSeconds: number): Promise<void>;
}

interface DistributedMetricsOptions {
  readonly backend?: DistributedMetricsBackend | null;
  readonly ttlSeconds?: number;
  readonly maxSamples?: number;
  readonly env?: Env;
}

class RedisCacheBackendAdapter implements DistributedMetricsBackend {
  async get<T>(key: string): Promise<T | null> {
    const cache = getRedisCache();
    if (!cache.isConnected()) return null;
    return cache.get<T>(key);
  }

  async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
    const cache = getRedisCache();
    if (!cache.isConnected()) return;
    await cache.set(key, value, ttlSeconds);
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
   * replicate the delta to Redis when `DISTRIBUTED_METRICS_REDIS=on`.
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
   * asynchronously to Redis when `DISTRIBUTED_METRICS_REDIS=on`.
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
      const remote = await this.backend.get<Record<string, number>>(
        `${KEY_PREFIX}counters:${namespace}`
      );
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
      const remote = await this.backend.get<T[]>(`${KEY_PREFIX}samples:${namespace}`);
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
    const key = `${KEY_PREFIX}counters:${namespace}`;
    try {
      const existing = (await this.backend.get<Record<string, number>>(key)) ?? {};
      const updated = { ...existing, [metric]: (existing[metric] ?? 0) + delta };
      await this.backend.set(key, updated, this.ttlSeconds);
    } catch (err) {
      log.debug({ namespace, metric, err: String(err) }, 'Redis counter replication skipped');
    }
  }

  private async replicateSample<T>(namespace: string, sample: T): Promise<void> {
    const key = `${KEY_PREFIX}samples:${namespace}`;
    try {
      const existing = (await this.backend.get<T[]>(key)) ?? [];
      existing.push(sample);
      const bounded =
        existing.length > this.maxSamples ? existing.slice(-this.maxSamples) : existing;
      await this.backend.set(key, bounded, this.ttlSeconds);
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
