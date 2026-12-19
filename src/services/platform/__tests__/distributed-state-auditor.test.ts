import { describe, expect, it } from 'vitest';
import { auditDistributedStateHazards } from '../distributed-state-auditor.js';

describe('auditDistributedStateHazards', () => {
  it('passes stores backed by Redis, Firestore, or bounded single-replica caches', () => {
    const report = auditDistributedStateHazards({
      stores: [
        {
          storeName: 'apiRateLimiter',
          modulePath: 'src/api/rate-limiter.ts',
          domain: 'rate-limiter',
          backing: 'redis',
          maxReplicas: 12,
          perCallerScoped: false,
          hasTtlEviction: true,
        },
        {
          storeName: 'localReadThroughCache',
          modulePath: 'src/services/cache/local.ts',
          domain: 'general-cache',
          backing: 'memory-map',
          maxReplicas: 1,
          perCallerScoped: false,
          hasTtlEviction: true,
          maxEntriesCap: 2000,
        },
      ],
    });

    expect(report.verdict).toBe('replica_safe');
    expect(report.readinessScore).toBe(100);
    expect(report.replicaSafeStores).toBe(2);
    expect(report.findings).toHaveLength(0);
  });

  it('flags split-brain critical hazards on multi-replica memory rate limiters and per-caller state', () => {
    const report = auditDistributedStateHazards({
      stores: [
        {
          storeName: 'inMemoryRateLimit',
          modulePath: 'src/api/auth-middleware.ts',
          domain: 'rate-limiter',
          backing: 'memory-map',
          maxReplicas: 8,
          perCallerScoped: false,
          hasTtlEviction: false,
        },
        {
          storeName: 'callerEmotionCache',
          modulePath: 'src/agents/voice-agent/caller-state.ts',
          domain: 'caller-context',
          backing: 'memory-map',
          maxReplicas: 4,
          perCallerScoped: true,
          hasTtlEviction: true,
          maxEntriesCap: 500,
        },
      ],
    });

    expect(report.verdict).toBe('split_brain_critical');
    expect(report.criticalCount).toBe(2);
    expect(report.findings.map((f) => f.code)).toEqual(
      expect.arrayContaining([
        'MULTI_REPLICA_SPLIT_BRAIN_RATE_LIMIT',
        'PER_CALLER_MODULE_STATE_HAZARD',
        'UNBOUNDED_MEMORY_STORE',
      ])
    );
  });

  it('recommends migration for multi-replica in-memory metrics hubs and routing caches', () => {
    const report = auditDistributedStateHazards({
      stores: [
        {
          storeName: 'observabilityHub',
          modulePath: 'src/services/observability/hub.ts',
          domain: 'metrics-hub',
          backing: 'memory-map',
          maxReplicas: 6,
          perCallerScoped: false,
          hasTtlEviction: true,
          maxEntriesCap: 5000,
        },
      ],
    });

    expect(report.verdict).toBe('migration_recommended');
    expect(report.criticalCount).toBe(0);
    expect(report.highCount).toBe(1);
    expect(report.findings[0]?.code).toBe('MULTI_REPLICA_IN_MEMORY_STATE');
  });

  it('flags unbounded memory caches exceeding maxSafeUnboundedEntries cap', () => {
    const report = auditDistributedStateHazards({
      maxSafeUnboundedEntries: 1000,
      stores: [
        {
          storeName: 'oversizedCache',
          modulePath: 'src/services/cache/big.ts',
          domain: 'general-cache',
          backing: 'memory-map',
          maxReplicas: 1,
          perCallerScoped: false,
          hasTtlEviction: true,
          maxEntriesCap: 50_000,
        },
      ],
    });

    expect(report.verdict).toBe('migration_recommended');
    expect(report.mediumCount).toBe(1);
    expect(report.findings[0]?.code).toBe('UNBOUNDED_MEMORY_STORE');
  });
});
