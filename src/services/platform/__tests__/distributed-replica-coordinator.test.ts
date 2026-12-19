import { describe, expect, it } from 'vitest';
import { coordinateReplicaBudgets } from '../distributed-replica-coordinator.js';

describe('distributed-replica-coordinator', () => {
  it('allocates demand-weighted budgets summing to globalLimit and evicts stale replicas', () => {
    const plan = coordinateReplicaBudgets({
      globalLimitPerWindow: 1000,
      windowMs: 60_000,
      nowMs: 100_000,
      heartbeatTtlMs: 15_000,
      replicas: [
        { replicaId: 'r1', activeSessions: 30, windowCount: 200, lastHeartbeatMs: 95_000 },
        { replicaId: 'r2', activeSessions: 10, windowCount: 50, lastHeartbeatMs: 98_000 },
        { replicaId: 'r-stale', activeSessions: 20, windowCount: 900, lastHeartbeatMs: 50_000 },
      ],
    });

    expect(plan.healthyReplicaCount).toBe(2);
    expect(plan.evictedReplicaIds).toEqual(['r-stale']);
    expect(plan.globalWindowUsed).toBe(250);
    expect(plan.throttled).toBe(false);

    const totalAllocated = plan.allocations.reduce((sum, a) => sum + a.allocatedBudget, 0);
    expect(totalAllocated).toBe(1000);
    expect(plan.allocations[0]?.allocatedBudget).toBe(750);
    expect(plan.allocations[1]?.allocatedBudget).toBe(250);
    expect(plan.allocations[0]?.recommendedAction).toBe('allow');
  });

  it('triggers global load shedding when combined replica counts hit the global cap', () => {
    const plan = coordinateReplicaBudgets({
      globalLimitPerWindow: 500,
      windowMs: 60_000,
      nowMs: 50_000,
      replicas: [
        { replicaId: 'r1', activeSessions: 5, windowCount: 300, lastHeartbeatMs: 49_000 },
        { replicaId: 'r2', activeSessions: 5, windowCount: 220, lastHeartbeatMs: 49_500 },
      ],
    });

    expect(plan.throttled).toBe(true);
    expect(plan.globalWindowUsed).toBe(520);
    expect(plan.allocations.every((a) => a.recommendedAction === 'shed_load')).toBe(true);
    expect(plan.allocations.every((a) => a.remainingBudget === 0)).toBe(true);
  });

  it('recommends drain when a single replica exceeds 85% of its local allocation', () => {
    const plan = coordinateReplicaBudgets({
      globalLimitPerWindow: 100,
      windowMs: 60_000,
      nowMs: 50_000,
      replicas: [
        { replicaId: 'r1', activeSessions: 10, windowCount: 45, lastHeartbeatMs: 49_000 },
        { replicaId: 'r2', activeSessions: 10, windowCount: 5, lastHeartbeatMs: 49_000 },
      ],
    });

    expect(plan.throttled).toBe(false);
    expect(plan.allocations[0]?.recommendedAction).toBe('drain');
    expect(plan.allocations[1]?.recommendedAction).toBe('allow');
  });

  it('handles empty or all-stale replica fleets safely', () => {
    const plan = coordinateReplicaBudgets({
      globalLimitPerWindow: 100,
      windowMs: 60_000,
      nowMs: 100_000,
      replicas: [{ replicaId: 'dead', activeSessions: 1, windowCount: 10, lastHeartbeatMs: 1_000 }],
    });

    expect(plan.healthyReplicaCount).toBe(0);
    expect(plan.evictedReplicaIds).toEqual(['dead']);
    expect(plan.allocations).toEqual([]);
  });
});
