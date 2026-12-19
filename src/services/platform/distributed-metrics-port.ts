/**
 * Distributed Cross-Replica Metric & Sliding-Window Rate-Limit Store Port.
 *
 * Eliminates single-process RAM assumptions across horizontal Cloud Run
 * replicas and LiveKit workers via a minimal Redis-compatible state port with a
 * deterministic in-memory fallback adapter (explicit `nowMs`, zero wall-clock
 * coupling).
 *
 * @module services/platform/distributed-metrics-port
 */

interface SlidingWindowDecision {
  readonly allowed: boolean;
  readonly currentCount: number;
  readonly remaining: number;
  readonly limit: number;
  readonly retryAfterMs: number;
}

interface DistributedStateBackend {
  incrByWithTtl: (key: string, delta: number, ttlMs: number, nowMs: number) => Promise<number>;
  getNumber: (key: string, nowMs: number) => Promise<number>;
  slidingWindowHit: (
    key: string,
    limit: number,
    windowMs: number,
    nowMs: number
  ) => Promise<SlidingWindowDecision>;
}

export interface RedisLikeStateClient {
  incrby: (key: string, delta: number) => Promise<number>;
  pexpire: (key: string, ttlMs: number) => Promise<number>;
  get: (key: string) => Promise<string | null>;
  zremrangebyscore: (key: string, min: number, max: number) => Promise<number>;
  zcard: (key: string) => Promise<number>;
  zadd: (key: string, score: number, member: string) => Promise<number>;
}

const MAX_KEYS = 2048;

interface CounterCell {
  value: number;
  expiresAtMs: number;
}

/** Deterministic in-memory adapter implementing the distributed state contract. */
class InMemoryDistributedStateBackend implements DistributedStateBackend {
  private readonly counters = new Map<string, CounterCell>();
  private readonly windows = new Map<string, number[]>();

  async incrByWithTtl(key: string, delta: number, ttlMs: number, nowMs: number): Promise<number> {
    await Promise.resolve();
    const existing = this.counters.get(key);
    const active = existing && existing.expiresAtMs > nowMs ? existing.value : 0;
    const next = active + delta;
    if (!this.counters.has(key) && this.counters.size >= MAX_KEYS) {
      const oldest = this.counters.keys().next().value;
      if (oldest !== undefined) this.counters.delete(oldest);
    }
    this.counters.set(key, { value: next, expiresAtMs: nowMs + Math.max(1, ttlMs) });
    return next;
  }

  async getNumber(key: string, nowMs: number): Promise<number> {
    await Promise.resolve();
    const cell = this.counters.get(key);
    if (!cell || cell.expiresAtMs <= nowMs) {
      this.counters.delete(key);
      return 0;
    }
    return cell.value;
  }

  async slidingWindowHit(
    key: string,
    limit: number,
    windowMs: number,
    nowMs: number
  ): Promise<SlidingWindowDecision> {
    await Promise.resolve();
    const safeLimit = Math.max(1, Math.floor(limit));
    const safeWindow = Math.max(1, Math.floor(windowMs));
    const cutoff = nowMs - safeWindow;
    const prev = (this.windows.get(key) ?? []).filter((ts) => ts > cutoff);

    if (prev.length >= safeLimit) {
      this.windows.set(key, prev);
      const retryAfterMs = Math.max(1, prev[0] + safeWindow - nowMs);
      return {
        allowed: false,
        currentCount: prev.length,
        remaining: 0,
        limit: safeLimit,
        retryAfterMs,
      };
    }

    prev.push(nowMs);
    if (!this.windows.has(key) && this.windows.size >= MAX_KEYS) {
      const oldest = this.windows.keys().next().value;
      if (oldest !== undefined) this.windows.delete(oldest);
    }
    this.windows.set(key, prev);
    return {
      allowed: true,
      currentCount: prev.length,
      remaining: Math.max(0, safeLimit - prev.length),
      limit: safeLimit,
      retryAfterMs: 0,
    };
  }

  clear(): void {
    this.counters.clear();
    this.windows.clear();
  }
}

/** Adapter wrapping any ioredis-compatible client for cross-replica state sharing. */
function createRedisStateBackend(
  client: RedisLikeStateClient,
  keyPrefix = 'ferni:dist:'
): DistributedStateBackend {
  let seq = 0;
  return {
    async incrByWithTtl(key, delta, ttlMs) {
      const fullKey = `${keyPrefix}ctr:${key}`;
      const next = await client.incrby(fullKey, delta);
      await client.pexpire(fullKey, Math.max(1, ttlMs));
      return next;
    },
    async getNumber(key) {
      const raw = await client.get(`${keyPrefix}ctr:${key}`);
      const parsed = raw === null ? 0 : Number(raw);
      return Number.isFinite(parsed) ? parsed : 0;
    },
    async slidingWindowHit(key, limit, windowMs, nowMs) {
      const safeLimit = Math.max(1, Math.floor(limit));
      const safeWindow = Math.max(1, Math.floor(windowMs));
      const fullKey = `${keyPrefix}rl:${key}`;
      await client.zremrangebyscore(fullKey, 0, nowMs - safeWindow);
      const count = await client.zcard(fullKey);
      if (count >= safeLimit) {
        return {
          allowed: false,
          currentCount: count,
          remaining: 0,
          limit: safeLimit,
          retryAfterMs: safeWindow,
        };
      }
      seq += 1;
      await client.zadd(fullKey, nowMs, `${nowMs}:${seq}`);
      await client.pexpire(fullKey, safeWindow);
      return {
        allowed: true,
        currentCount: count + 1,
        remaining: Math.max(0, safeLimit - count - 1),
        limit: safeLimit,
        retryAfterMs: 0,
      };
    },
  };
}

/** Replica-safe telemetry & rate-limit coordinator backed by an injectable store port. */
class DistributedTelemetryCoordinator {
  constructor(private readonly backend: DistributedStateBackend) {}

  async recordMetric(name: string, delta: number, ttlMs: number, nowMs: number): Promise<number> {
    return this.backend.incrByWithTtl(name, delta, ttlMs, nowMs);
  }

  async snapshotMetrics(
    names: readonly string[],
    nowMs: number
  ): Promise<Readonly<Record<string, number>>> {
    const entries = await Promise.all(
      names.map(async (name): Promise<[string, number]> => [
        name,
        await this.backend.getNumber(name, nowMs),
      ])
    );
    return Object.fromEntries(entries);
  }

  async checkRateLimit(
    bucketKey: string,
    limit: number,
    windowMs: number,
    nowMs: number
  ): Promise<SlidingWindowDecision> {
    return this.backend.slidingWindowHit(bucketKey, limit, windowMs, nowMs);
  }
}

const defaultBackend = new InMemoryDistributedStateBackend();
const defaultCoordinator = new DistributedTelemetryCoordinator(defaultBackend);

/**
 * Returns the shared distributed coordinator by default, or constructs a fresh
 * coordinator bound to an injected Redis-compatible client (or an isolated
 * in-memory store when `client === null` for replica-isolation testing).
 */
export function getDistributedTelemetryCoordinator(
  client?: RedisLikeStateClient | null
): DistributedTelemetryCoordinator {
  if (client === undefined) return defaultCoordinator;
  if (client === null)
    return new DistributedTelemetryCoordinator(new InMemoryDistributedStateBackend());
  return new DistributedTelemetryCoordinator(createRedisStateBackend(client));
}
