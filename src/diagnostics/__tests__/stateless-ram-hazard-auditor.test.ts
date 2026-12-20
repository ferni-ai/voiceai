import { describe, expect, it } from 'vitest';
import { auditStatelessRamHazards } from '../stateless-ram-hazard-auditor.js';

describe('auditStatelessRamHazards', () => {
  it('returns stateless_ready for immutable constant lookup tables and Redis-backed modules', () => {
    const report = auditStatelessRamHazards({
      modules: [
        {
          path: 'src/api/routes.ts',
          content: [
            "import { redisClient } from '../services/redis/index.js';",
            'const ALLOWED_ROLES = new Set(["admin", "member"]);',
            'const fallbackCache = new Map<string, number>();',
            'export async function check(k: string) { return redisClient.get(k); }',
          ].join('\n'),
        },
      ],
    });

    expect(report.verdict).toBe('stateless_ready');
    expect(report.statelessReadinessScore).toBe(100);
    expect(report.summary.cleanModules).toBe(1);
    expect(report.findings).toHaveLength(0);
  });

  it('flags module-level caller/rate-limit Maps without Redis as critical stateful_hazard', () => {
    const report = auditStatelessRamHazards({
      modules: [
        {
          path: 'src/api/rate-limiter.ts',
          content: [
            'const callerRequestCounts = new Map<string, number>();',
            'export function hit(id: string) { callerRequestCounts.set(id, 1); }',
          ].join('\n'),
        },
      ],
    });

    expect(report.verdict).toBe('stateful_hazard');
    expect(report.summary.criticalCount).toBe(1);
    expect(report.findings[0]?.ruleId).toBe('IN_PROCESS_RATE_LIMIT_STATE');
    expect(report.findings[0]?.symbol).toBe('callerRequestCounts');
  });

  it('flags module-level mutable Sets and arrays as warnings_only', () => {
    const report = auditStatelessRamHazards({
      modules: [
        {
          path: 'src/observability/speech-metrics.ts',
          content: [
            'const seenIds = new Set<string>();',
            'const recentLatencies: number[] = [];',
          ].join('\n'),
        },
      ],
    });

    expect(report.verdict).toBe('warnings_only');
    expect(report.summary.warningCount).toBe(2);
    expect(report.findings.map((f) => f.ruleId)).toEqual([
      'MODULE_MUTABLE_SET_NO_REDIS',
      'MODULE_MUTABLE_ARRAY_STATE',
    ]);
  });

  it('ignores local function-scoped Maps while still catching unbacked top-level Maps', () => {
    const report = auditStatelessRamHazards({
      modules: [
        {
          path: 'src/services/routing/metrics.ts',
          content: [
            'export function compute() {',
            '  const localTotals = new Map<string, number>();',
            '  return localTotals;',
            '}',
            'const routingHistory = new Map<string, number>();',
          ].join('\n'),
        },
      ],
    });

    expect(report.verdict).toBe('warnings_only');
    expect(report.findings).toHaveLength(1);
    expect(report.findings[0]?.symbol).toBe('routingHistory');
    expect(report.findings[0]?.line).toBe(5);
  });
});
