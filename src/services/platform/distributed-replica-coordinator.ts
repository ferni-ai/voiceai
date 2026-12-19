/**
 * Distributed Multi-Replica State & Rate-Limit Budget Coordinator
 *
 * Pure stateless coordinator replacing single-process in-memory maps across
 * horizontally scaled Cloud Run API replicas and LiveKit Cloud voice workers:
 * - Heartbeat-based stale replica eviction
 * - CRDT-style sliding-window counter aggregation across live replicas
 * - Demand-weighted global rate-limit budget allocation (sum <= globalLimit)
 * - Load-shedding and drain recommendations under saturation
 */

export interface ReplicaWindowState {
  readonly replicaId: string;
  readonly activeSessions: number;
  readonly windowCount: number;
  readonly lastHeartbeatMs: number;
  readonly capacityWeight?: number;
}

export interface ReplicaCoordinationInput {
  readonly globalLimitPerWindow: number;
  readonly windowMs: number;
  readonly nowMs: number;
  readonly heartbeatTtlMs?: number;
  readonly replicas: readonly ReplicaWindowState[];
}

type ReplicaAction = 'allow' | 'shed_load' | 'drain';

interface ReplicaBudgetAllocation {
  readonly replicaId: string;
  readonly allocatedBudget: number;
  readonly remainingBudget: number;
  readonly utilization: number;
  readonly recommendedAction: ReplicaAction;
}

export interface ReplicaCoordinationPlan {
  readonly healthyReplicaCount: number;
  readonly evictedReplicaIds: readonly string[];
  readonly globalWindowUsed: number;
  readonly globalLimitPerWindow: number;
  readonly globalUtilization: number;
  readonly throttled: boolean;
  readonly allocations: readonly ReplicaBudgetAllocation[];
}

const DEFAULT_HEARTBEAT_TTL_MS = 15_000;

function round(value: number, decimals = 4): number {
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}

function effectiveDemandWeight(replica: ReplicaWindowState): number {
  const baseWeight = Math.max(0.1, replica.capacityWeight ?? 1);
  const sessionWeight = Math.max(1, replica.activeSessions);
  return baseWeight * sessionWeight;
}

function decideReplicaAction(
  globalThrottled: boolean,
  remainingBudget: number,
  utilization: number
): ReplicaAction {
  if (globalThrottled || remainingBudget <= 0) return 'shed_load';
  if (utilization >= 0.85) return 'drain';
  return 'allow';
}

export function coordinateReplicaBudgets(input: ReplicaCoordinationInput): ReplicaCoordinationPlan {
  const globalLimit = Math.max(1, Math.floor(input.globalLimitPerWindow));
  const ttlMs = Math.max(1_000, input.heartbeatTtlMs ?? DEFAULT_HEARTBEAT_TTL_MS);

  const healthy: ReplicaWindowState[] = [];
  const evictedReplicaIds: string[] = [];

  for (const replica of input.replicas) {
    if (input.nowMs - replica.lastHeartbeatMs > ttlMs) {
      evictedReplicaIds.push(replica.replicaId);
    } else {
      healthy.push(replica);
    }
  }

  const globalWindowUsed = healthy.reduce((sum, r) => sum + Math.max(0, r.windowCount), 0);
  const globalUtilization = round(globalWindowUsed / globalLimit, 4);
  const throttled = globalWindowUsed >= globalLimit;

  if (healthy.length === 0) {
    return {
      healthyReplicaCount: 0,
      evictedReplicaIds,
      globalWindowUsed: 0,
      globalLimitPerWindow: globalLimit,
      globalUtilization: 0,
      throttled: false,
      allocations: [],
    };
  }

  const weights = healthy.map(effectiveDemandWeight);
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const globalRemaining = Math.max(0, globalLimit - globalWindowUsed);

  let remainingPool = globalLimit;
  const allocations: ReplicaBudgetAllocation[] = healthy.map((replica, index) => {
    const share = (weights.at(index) ?? 1) / totalWeight;
    const isLast = index === healthy.length - 1;
    const rawAlloc = isLast ? remainingPool : Math.floor(globalLimit * share);
    const allocatedBudget = Math.max(0, Math.min(remainingPool, rawAlloc));
    remainingPool -= allocatedBudget;

    const used = Math.max(0, replica.windowCount);
    const localRemaining = Math.max(0, allocatedBudget - used);
    const remainingBudget = Math.min(localRemaining, globalRemaining);
    const utilization = allocatedBudget > 0 ? round(used / allocatedBudget, 4) : 1;

    return {
      replicaId: replica.replicaId,
      allocatedBudget,
      remainingBudget,
      utilization,
      recommendedAction: decideReplicaAction(throttled, remainingBudget, utilization),
    };
  });

  return {
    healthyReplicaCount: healthy.length,
    evictedReplicaIds,
    globalWindowUsed,
    globalLimitPerWindow: globalLimit,
    globalUtilization,
    throttled,
    allocations,
  };
}
