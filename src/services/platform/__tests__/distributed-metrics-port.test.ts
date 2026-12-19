import { describe, expect, it } from 'vitest';
import {
  getDistributedTelemetryCoordinator,
  type RedisLikeStateClient,
} from '../distributed-metrics-port.js';

describe('distributed-metrics-port', () => {
  it('enforces sliding-window rate limits and TTL-bounded counters deterministically', async () => {
    const coordinator = getDistributedTelemetryCoordinator(null);
    const t0 = 1_700_000_000_000;

    const d1 = await coordinator.checkRateLimit('user-1:tts', 2, 10_000, t0);
    const d2 = await coordinator.checkRateLimit('user-1:tts', 2, 10_000, t0 + 2_000);
    const d3 = await coordinator.checkRateLimit('user-1:tts', 2, 10_000, t0 + 4_000);
    expect(d1.allowed).toBe(true);
    expect(d2.allowed).toBe(true);
    expect(d3.allowed).toBe(false);
    expect(d3.retryAfterMs).toBe(6_000);

    const d4 = await coordinator.checkRateLimit('user-1:tts', 2, 10_000, t0 + 10_500);
    expect(d4.allowed).toBe(true);

    await coordinator.recordMetric('voice.turns', 3, 5_000, t0);
    await coordinator.recordMetric('voice.turns', 4, 5_000, t0 + 1_000);
    expect(await coordinator.snapshotMetrics(['voice.turns'], t0 + 2_000)).toEqual({
      'voice.turns': 7,
    });
    expect(await coordinator.snapshotMetrics(['voice.turns'], t0 + 7_000)).toEqual({
      'voice.turns': 0,
    });
  });

  it('shares counter and sliding-window state across replicas via a Redis-compatible client', async () => {
    const kv = new Map<string, number>();
    const zsets = new Map<string, Array<{ score: number; member: string }>>();
    const mockRedis: RedisLikeStateClient = {
      async incrby(key, delta) {
        await Promise.resolve();
        const next = (kv.get(key) ?? 0) + delta;
        kv.set(key, next);
        return next;
      },
      async pexpire() {
        await Promise.resolve();
        return 1;
      },
      async get(key) {
        await Promise.resolve();
        return kv.has(key) ? String(kv.get(key)) : null;
      },
      async zremrangebyscore(key, _min, max) {
        await Promise.resolve();
        const list = zsets.get(key) ?? [];
        const kept = list.filter((e) => e.score > max);
        zsets.set(key, kept);
        return list.length - kept.length;
      },
      async zcard(key) {
        await Promise.resolve();
        return (zsets.get(key) ?? []).length;
      },
      async zadd(key, score, member) {
        await Promise.resolve();
        const list = zsets.get(key) ?? [];
        list.push({ score, member });
        zsets.set(key, list);
        return 1;
      },
    };

    const replicaA = getDistributedTelemetryCoordinator(mockRedis);
    const replicaB = getDistributedTelemetryCoordinator(mockRedis);
    expect(await replicaA.recordMetric('calls.active', 2, 60_000, 1000)).toBe(2);
    expect(await replicaB.snapshotMetrics(['calls.active'], 1000)).toEqual({
      'calls.active': 2,
    });
    const hit = await replicaA.checkRateLimit('api:u1', 1, 5_000, 1000);
    const blocked = await replicaB.checkRateLimit('api:u1', 1, 5_000, 2000);
    expect(hit.allowed).toBe(true);
    expect(blocked.allowed).toBe(false);
  });
});
