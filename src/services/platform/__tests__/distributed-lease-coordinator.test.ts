import { describe, expect, it } from 'vitest';
import {
  evaluateDistributedLeaseCoordination,
  type DistributedLeaseState,
  type SlidingWindowRateState,
} from '../distributed-lease-coordinator.js';

describe('evaluateDistributedLeaseCoordination', () => {
  const nowMs = 1_750_000_000_000;
  const healthyRate: SlidingWindowRateState = {
    windowStartMs: nowMs - 10_000,
    windowDurationMs: 60_000,
    currentCount: 5,
    previousWindowCount: 10,
    hardLimit: 100,
    softLimitRatio: 0.8,
  };

  it('grants a monotonic fencing token on expired lease takeover', () => {
    const expiredLease: DistributedLeaseState = {
      resourceKey: 'call:room-42',
      holderReplicaId: 'replica-old',
      fencingToken: 7,
      expiresAtMs: nowMs - 1000,
    };

    const result = evaluateDistributedLeaseCoordination(
      expiredLease,
      { replicaId: 'replica-new', requestedTtlMs: 15_000, nowMs },
      healthyRate
    );

    expect(result.leaseDecision).toBe('granted');
    expect(result.nextHolderReplicaId).toBe('replica-new');
    expect(result.nextFencingToken).toBe(8);
    expect(result.rateDecision).toBe('allow');
    expect(result.reasonCodes).toContain('EXPIRED_LEASE_TAKEOVER');
  });

  it('rejects stale fencing tokens even if the current lease has expired', () => {
    const lease: DistributedLeaseState = {
      resourceKey: 'call:room-42',
      holderReplicaId: 'replica-b',
      fencingToken: 12,
      expiresAtMs: nowMs - 500,
    };

    const result = evaluateDistributedLeaseCoordination(
      lease,
      { replicaId: 'replica-zombie', requestedTtlMs: 10_000, presentedFencingToken: 9, nowMs },
      healthyRate
    );

    expect(result.leaseDecision).toBe('denied_stale_fence');
    expect(result.nextFencingToken).toBe(12);
    expect(result.reasonCodes).toContain('STALE_FENCING_TOKEN');
  });

  it('denies takeover while an active peer holds the lease and renews for the same holder', () => {
    const activeLease: DistributedLeaseState = {
      resourceKey: 'call:room-99',
      holderReplicaId: 'replica-a',
      fencingToken: 3,
      expiresAtMs: nowMs + 8_000,
    };

    const denied = evaluateDistributedLeaseCoordination(
      activeLease,
      { replicaId: 'replica-b', requestedTtlMs: 10_000, nowMs },
      healthyRate
    );
    expect(denied.leaseDecision).toBe('denied_held_by_peer');
    expect(denied.retryAfterMs).toBe(8_000);

    const renewed = evaluateDistributedLeaseCoordination(
      activeLease,
      { replicaId: 'replica-a', requestedTtlMs: 10_000, presentedFencingToken: 3, nowMs },
      healthyRate
    );
    expect(renewed.leaseDecision).toBe('renewed');
    expect(renewed.nextExpiresAtMs).toBe(nowMs + 10_000);
  });

  it('enforces distributed sliding-window hard rate limits across overlapping windows', () => {
    const activeLease: DistributedLeaseState = {
      resourceKey: 'rate:user-1',
      holderReplicaId: 'replica-a',
      fencingToken: 1,
      expiresAtMs: nowMs + 5_000,
    };
    const hotRate: SlidingWindowRateState = {
      windowStartMs: nowMs - 30_000,
      windowDurationMs: 60_000,
      currentCount: 60,
      previousWindowCount: 90,
      hardLimit: 100,
      softLimitRatio: 0.8,
    };

    const result = evaluateDistributedLeaseCoordination(
      activeLease,
      { replicaId: 'replica-a', requestedTtlMs: 5_000, nowMs },
      hotRate
    );
    expect(result.effectiveWindowRate).toBe(105);
    expect(result.rateDecision).toBe('reject_hard');
    expect(result.reasonCodes).toContain('SLIDING_WINDOW_HARD_LIMIT');
  });
});
