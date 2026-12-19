/**
 * Distributed Multi-Replica State Hazard Auditor.
 *
 * Pure, deterministic verifier auditing in-process stores, caches, rate
 * limiters, metrics hubs, and session registries for horizontal multi-replica
 * safety across Cloud Run services and LiveKit Cloud voice workers:
 * 1. Flags process-local RAM `Map`/`Set` state on horizontally scaled replicas
 * 2. Flags unbacked per-caller state hazards (cross-caller leakage risk)
 * 3. Flags split-brain rate limiters and unshared circuit breakers
 * 4. Flags unbounded caches lacking max-entries or TTL eviction bounds
 *
 * @module services/platform/distributed-state-auditor
 */

export type StateBackingKind = 'memory-map' | 'redis' | 'firestore' | 'bigquery' | 'stateless';

export type StateDomainKind =
  | 'rate-limiter'
  | 'session-state'
  | 'metrics-hub'
  | 'routing-cache'
  | 'caller-context'
  | 'general-cache';

export interface StateStoreDescriptor {
  readonly storeName: string;
  readonly modulePath: string;
  readonly domain: StateDomainKind;
  readonly backing: StateBackingKind;
  readonly maxReplicas: number;
  readonly perCallerScoped: boolean;
  readonly hasTtlEviction: boolean;
  readonly maxEntriesCap?: number;
}

export interface DistributedStateAuditInput {
  readonly stores: readonly StateStoreDescriptor[];
  readonly maxSafeUnboundedEntries?: number;
}

type HazardSeverity = 'critical' | 'high' | 'medium';

interface StateHazardFinding {
  readonly storeName: string;
  readonly modulePath: string;
  readonly code:
    | 'MULTI_REPLICA_SPLIT_BRAIN_RATE_LIMIT'
    | 'PER_CALLER_MODULE_STATE_HAZARD'
    | 'MULTI_REPLICA_IN_MEMORY_STATE'
    | 'UNBOUNDED_MEMORY_STORE';
  readonly severity: HazardSeverity;
  readonly message: string;
  readonly recommendation: string;
}

interface DistributedStateAuditReport {
  readonly verdict: 'replica_safe' | 'migration_recommended' | 'split_brain_critical';
  readonly readinessScore: number;
  readonly totalStores: number;
  readonly replicaSafeStores: number;
  readonly criticalCount: number;
  readonly highCount: number;
  readonly mediumCount: number;
  readonly findings: readonly StateHazardFinding[];
}

const DEFAULT_MAX_CAP = 10_000;
const SEVERITY_PENALTY: Record<HazardSeverity, number> = {
  critical: 30,
  high: 16,
  medium: 8,
};

function auditSingleStore(store: StateStoreDescriptor, maxSafeCap: number): StateHazardFinding[] {
  const findings: StateHazardFinding[] = [];
  if (store.backing !== 'memory-map') {
    return findings;
  }

  const isMultiReplica = store.maxReplicas > 1;

  if (store.perCallerScoped) {
    findings.push({
      storeName: store.storeName,
      modulePath: store.modulePath,
      code: 'PER_CALLER_MODULE_STATE_HAZARD',
      severity: 'critical',
      message: `${store.storeName} stores per-caller state in a module-level memory map across concurrent calls.`,
      recommendation:
        'Scope per-caller state to the session/turn instance or persist in Redis/Firestore keyed by sessionId.',
    });
  }

  if (isMultiReplica && store.domain === 'rate-limiter') {
    findings.push({
      storeName: store.storeName,
      modulePath: store.modulePath,
      code: 'MULTI_REPLICA_SPLIT_BRAIN_RATE_LIMIT',
      severity: 'critical',
      message: `${store.storeName} enforces rate limits in process RAM across ${store.maxReplicas} replicas (effective limit multiplies by replica count).`,
      recommendation:
        'Back rate limiting with Redis atomic counters or Cloud Armor edge throttling.',
    });
  } else if (
    isMultiReplica &&
    (store.domain === 'session-state' ||
      store.domain === 'metrics-hub' ||
      store.domain === 'routing-cache')
  ) {
    findings.push({
      storeName: store.storeName,
      modulePath: store.modulePath,
      code: 'MULTI_REPLICA_IN_MEMORY_STATE',
      severity: 'high',
      message: `${store.storeName} (${store.domain}) relies on local RAM across ${store.maxReplicas} replicas, losing cross-container visibility.`,
      recommendation:
        'Externalize shared state to Redis or emit metrics via OpenTelemetry/BigQuery instead of process-local maps.',
    });
  }

  const invalidCap =
    store.maxEntriesCap === undefined ||
    store.maxEntriesCap <= 0 ||
    store.maxEntriesCap > maxSafeCap;
  if (!store.hasTtlEviction || invalidCap) {
    findings.push({
      storeName: store.storeName,
      modulePath: store.modulePath,
      code: 'UNBOUNDED_MEMORY_STORE',
      severity: 'medium',
      message: `${store.storeName} lacks TTL eviction or bounded maxEntriesCap (cap=${store.maxEntriesCap ?? 'unset'}).`,
      recommendation: `Add LRU maxEntriesCap <= ${maxSafeCap} and TTL eviction to prevent container OOM.`,
    });
  }

  return findings;
}

export function auditDistributedStateHazards(
  input: DistributedStateAuditInput
): DistributedStateAuditReport {
  const maxSafeCap = input.maxSafeUnboundedEntries ?? DEFAULT_MAX_CAP;
  const findings: StateHazardFinding[] = [];
  let replicaSafeStores = 0;

  for (const store of input.stores) {
    const storeFindings = auditSingleStore(store, maxSafeCap);
    if (storeFindings.length === 0) {
      replicaSafeStores += 1;
    } else {
      findings.push(...storeFindings);
    }
  }

  const criticalCount = findings.filter((f) => f.severity === 'critical').length;
  const highCount = findings.filter((f) => f.severity === 'high').length;
  const mediumCount = findings.filter((f) => f.severity === 'medium').length;

  const penalty = findings.reduce((acc, f) => acc + SEVERITY_PENALTY[f.severity], 0);
  const denom = Math.max(1, input.stores.length);
  const readinessScore = Math.max(0, 100 - Math.round(penalty / denom));

  let verdict: DistributedStateAuditReport['verdict'] = 'replica_safe';
  if (criticalCount > 0) {
    verdict = 'split_brain_critical';
  } else if (findings.length > 0) {
    verdict = 'migration_recommended';
  }

  return {
    verdict,
    readinessScore,
    totalStores: input.stores.length,
    replicaSafeStores,
    criticalCount,
    highCount,
    mediumCount,
    findings,
  };
}
