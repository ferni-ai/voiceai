/**
 * Multi-Replica Distributed State & Rate-Limit Lease Coordinator.
 *
 * Pure L2/L3 policy engine replacing single-process RAM map assumptions across
 * horizontal Cloud Run and LiveKit Cloud replicas. Evaluates monotonic fencing
 * token leases, heartbeat renewals, stale-replica fencing, and sliding-window
 * rate-limit admission deterministically.
 *
 * Zero vendor SDKs, zero network I/O, zero PII logging.
 *
 * @module services/platform/distributed-lease-coordinator
 */

type LeaseDecision = 'granted' | 'renewed' | 'denied_held_by_peer' | 'denied_stale_fence';
type RateLimitDecision = 'allow' | 'throttle_soft' | 'reject_hard';

export interface DistributedLeaseState {
  readonly resourceKey: string;
  readonly holderReplicaId: string | null;
  readonly fencingToken: number;
  readonly expiresAtMs: number;
}

export interface LeaseAcquisitionRequest {
  readonly replicaId: string;
  readonly requestedTtlMs: number;
  readonly presentedFencingToken?: number;
  readonly nowMs: number;
}

export interface SlidingWindowRateState {
  readonly windowStartMs: number;
  readonly windowDurationMs: number;
  readonly currentCount: number;
  readonly previousWindowCount: number;
  readonly hardLimit: number;
  readonly softLimitRatio: number;
}

export interface DistributedCoordinationResult {
  readonly resourceKey: string;
  readonly leaseDecision: LeaseDecision;
  readonly nextHolderReplicaId: string | null;
  readonly nextFencingToken: number;
  readonly nextExpiresAtMs: number;
  readonly retryAfterMs: number;
  readonly rateDecision: RateLimitDecision;
  readonly effectiveWindowRate: number;
  readonly reasonCodes: readonly string[];
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function evaluateRateLimit(
  rate: SlidingWindowRateState,
  nowMs: number
): { decision: RateLimitDecision; effectiveRate: number; retryAfterMs: number; reason?: string } {
  const duration = Math.max(1, rate.windowDurationMs);
  const elapsed = Math.max(0, Math.min(duration, nowMs - rate.windowStartMs));
  const previousWeight = 1 - elapsed / duration;
  const effectiveRate = round2(rate.currentCount + rate.previousWindowCount * previousWeight);
  const softLimit = rate.hardLimit * Math.min(1, Math.max(0.1, rate.softLimitRatio));

  if (effectiveRate >= rate.hardLimit) {
    return {
      decision: 'reject_hard',
      effectiveRate,
      retryAfterMs: Math.max(250, duration - elapsed),
      reason: 'SLIDING_WINDOW_HARD_LIMIT',
    };
  }
  if (effectiveRate >= softLimit) {
    return {
      decision: 'throttle_soft',
      effectiveRate,
      retryAfterMs: 0,
      reason: 'SLIDING_WINDOW_SOFT_THROTTLE',
    };
  }
  return { decision: 'allow', effectiveRate, retryAfterMs: 0 };
}

function evaluateLease(
  lease: DistributedLeaseState,
  req: LeaseAcquisitionRequest
): {
  decision: LeaseDecision;
  nextHolder: string | null;
  nextFence: number;
  nextExpiresAtMs: number;
  retryAfterMs: number;
  reason?: string;
} {
  const ttlMs = Math.max(500, Math.min(300_000, req.requestedTtlMs));
  const isExpired = lease.holderReplicaId === null || req.nowMs >= lease.expiresAtMs;

  if (req.presentedFencingToken !== undefined && req.presentedFencingToken < lease.fencingToken) {
    return {
      decision: 'denied_stale_fence',
      nextHolder: lease.holderReplicaId,
      nextFence: lease.fencingToken,
      nextExpiresAtMs: lease.expiresAtMs,
      retryAfterMs: Math.max(0, lease.expiresAtMs - req.nowMs),
      reason: 'STALE_FENCING_TOKEN',
    };
  }

  if (isExpired) {
    return {
      decision: 'granted',
      nextHolder: req.replicaId,
      nextFence: lease.fencingToken + 1,
      nextExpiresAtMs: req.nowMs + ttlMs,
      retryAfterMs: 0,
      reason: lease.holderReplicaId === null ? 'FRESH_LEASE_GRANTED' : 'EXPIRED_LEASE_TAKEOVER',
    };
  }

  if (lease.holderReplicaId === req.replicaId) {
    return {
      decision: 'renewed',
      nextHolder: req.replicaId,
      nextFence: lease.fencingToken,
      nextExpiresAtMs: req.nowMs + ttlMs,
      retryAfterMs: 0,
      reason: 'LEASE_HEARTBEAT_RENEWED',
    };
  }

  return {
    decision: 'denied_held_by_peer',
    nextHolder: lease.holderReplicaId,
    nextFence: lease.fencingToken,
    nextExpiresAtMs: lease.expiresAtMs,
    retryAfterMs: Math.max(100, lease.expiresAtMs - req.nowMs),
    reason: 'LEASE_HELD_BY_ACTIVE_PEER',
  };
}

/**
 * Evaluates a multi-replica lease acquisition/renewal request together with
 * distributed sliding-window rate-limit admission.
 */
export function evaluateDistributedLeaseCoordination(
  lease: DistributedLeaseState,
  req: LeaseAcquisitionRequest,
  rate: SlidingWindowRateState
): DistributedCoordinationResult {
  const rateOutcome = evaluateRateLimit(rate, req.nowMs);
  const leaseOutcome = evaluateLease(lease, req);
  const reasonCodes: string[] = [];

  if (leaseOutcome.reason !== undefined) reasonCodes.push(leaseOutcome.reason);
  if (rateOutcome.reason !== undefined) reasonCodes.push(rateOutcome.reason);

  return {
    resourceKey: lease.resourceKey,
    leaseDecision: leaseOutcome.decision,
    nextHolderReplicaId: leaseOutcome.nextHolder,
    nextFencingToken: leaseOutcome.nextFence,
    nextExpiresAtMs: leaseOutcome.nextExpiresAtMs,
    retryAfterMs: Math.max(leaseOutcome.retryAfterMs, rateOutcome.retryAfterMs),
    rateDecision: rateOutcome.decision,
    effectiveWindowRate: rateOutcome.effectiveRate,
    reasonCodes,
  };
}
