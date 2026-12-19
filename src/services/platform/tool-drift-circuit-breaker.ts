/**
 * Real-Time Hallucination & Tool-Schema Drift Circuit Breaker.
 *
 * Pure L2/L3 reliability controller tracking per-tool JSON-Schema validation
 * failure rates, p95 latency regression multipliers, empty-result anomalies,
 * and consecutive error streaks to emit deterministic circuit-breaker state
 * transitions (`closed`, `degraded_shadow`, `half_open`, `open`) and fallback
 * routing directives without breaking active voice calls.
 *
 * Zero vendor SDKs, zero network I/O, zero PII logging.
 *
 * @module services/platform/tool-drift-circuit-breaker
 */

type CircuitBreakerState = 'closed' | 'degraded_shadow' | 'half_open' | 'open';
type RoutingDirective =
  'execute_primary' | 'shadow_and_fallback' | 'probe_single_request' | 'route_fallback_only';

export interface ToolDriftTelemetryWindow {
  readonly toolId: string;
  readonly currentState: CircuitBreakerState;
  readonly totalInvocations: number;
  readonly schemaValidationFailures: number;
  readonly emptyOrMalformedResults: number;
  readonly consecutiveFailures: number;
  readonly currentP95LatencyMs: number;
  readonly baselineP95LatencyMs: number;
  readonly openedAtMs: number | null;
  readonly nowMs: number;
}

export interface ToolDriftBreakerPolicy {
  readonly minSampleSize: number;
  readonly shadowSchemaFailureRate: number;
  readonly openSchemaFailureRate: number;
  readonly openEmptyResultRate: number;
  readonly maxConsecutiveFailures: number;
  readonly p95RegressionShadowMultiplier: number;
  readonly p95RegressionOpenMultiplier: number;
  readonly openCooldownMs: number;
}

export interface ToolDriftBreakerDecision {
  readonly toolId: string;
  readonly nextState: CircuitBreakerState;
  readonly routingDirective: RoutingDirective;
  readonly schemaFailureRate: number;
  readonly emptyResultRate: number;
  readonly latencyRegressionRatio: number;
  readonly cooldownRemainingMs: number;
  readonly reasonCodes: readonly string[];
}

export const DEFAULT_TOOL_DRIFT_POLICY: ToolDriftBreakerPolicy = {
  minSampleSize: 10,
  shadowSchemaFailureRate: 0.05,
  openSchemaFailureRate: 0.15,
  openEmptyResultRate: 0.35,
  maxConsecutiveFailures: 5,
  p95RegressionShadowMultiplier: 2.0,
  p95RegressionOpenMultiplier: 3.5,
  openCooldownMs: 60_000,
};

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function computeRates(window: ToolDriftTelemetryWindow): {
  schemaFailureRate: number;
  emptyResultRate: number;
  latencyRegressionRatio: number;
} {
  const denom = Math.max(1, window.totalInvocations);
  const baseline = Math.max(1, window.baselineP95LatencyMs);
  return {
    schemaFailureRate: round3(Math.max(0, window.schemaValidationFailures) / denom),
    emptyResultRate: round3(Math.max(0, window.emptyOrMalformedResults) / denom),
    latencyRegressionRatio: round3(Math.max(0, window.currentP95LatencyMs) / baseline),
  };
}

function collectHardOpenReasons(
  window: ToolDriftTelemetryWindow,
  rates: ReturnType<typeof computeRates>,
  policy: ToolDriftBreakerPolicy
): string[] {
  const reasons: string[] = [];
  if (window.consecutiveFailures >= policy.maxConsecutiveFailures) {
    reasons.push('CONSECUTIVE_FAILURE_STREAK');
  }
  if (window.totalInvocations >= policy.minSampleSize) {
    if (rates.schemaFailureRate >= policy.openSchemaFailureRate) {
      reasons.push('SCHEMA_DRIFT_CRITICAL');
    }
    if (rates.emptyResultRate >= policy.openEmptyResultRate) {
      reasons.push('EMPTY_RESULT_ANOMALY');
    }
    if (rates.latencyRegressionRatio >= policy.p95RegressionOpenMultiplier) {
      reasons.push('P95_LATENCY_REGRESSION_CRITICAL');
    }
  }
  return reasons;
}

function collectShadowReasons(
  window: ToolDriftTelemetryWindow,
  rates: ReturnType<typeof computeRates>,
  policy: ToolDriftBreakerPolicy
): string[] {
  if (window.totalInvocations < policy.minSampleSize) return [];
  const reasons: string[] = [];
  if (rates.schemaFailureRate >= policy.shadowSchemaFailureRate) {
    reasons.push('SCHEMA_DRIFT_ELEVATED');
  }
  if (rates.latencyRegressionRatio >= policy.p95RegressionShadowMultiplier) {
    reasons.push('P95_LATENCY_REGRESSION_ELEVATED');
  }
  return reasons;
}

/**
 * Evaluates a tool's schema-drift & latency telemetry window and returns the
 * next circuit-breaker state and deterministic fallback routing directive.
 */
export function evaluateToolDriftBreaker(
  window: ToolDriftTelemetryWindow,
  policy: ToolDriftBreakerPolicy = DEFAULT_TOOL_DRIFT_POLICY
): ToolDriftBreakerDecision {
  const rates = computeRates(window);

  if (window.currentState === 'open' && window.openedAtMs !== null) {
    const elapsed = Math.max(0, window.nowMs - window.openedAtMs);
    if (elapsed < policy.openCooldownMs) {
      return {
        toolId: window.toolId,
        nextState: 'open',
        routingDirective: 'route_fallback_only',
        ...rates,
        cooldownRemainingMs: policy.openCooldownMs - elapsed,
        reasonCodes: ['COOLDOWN_ACTIVE'],
      };
    }
    return {
      toolId: window.toolId,
      nextState: 'half_open',
      routingDirective: 'probe_single_request',
      ...rates,
      cooldownRemainingMs: 0,
      reasonCodes: ['COOLDOWN_ELAPSED_PROBE'],
    };
  }

  const hardReasons = collectHardOpenReasons(window, rates, policy);
  if (hardReasons.length > 0) {
    return {
      toolId: window.toolId,
      nextState: 'open',
      routingDirective: 'route_fallback_only',
      ...rates,
      cooldownRemainingMs: policy.openCooldownMs,
      reasonCodes: hardReasons,
    };
  }

  const shadowReasons = collectShadowReasons(window, rates, policy);
  if (shadowReasons.length > 0) {
    return {
      toolId: window.toolId,
      nextState: 'degraded_shadow',
      routingDirective: 'shadow_and_fallback',
      ...rates,
      cooldownRemainingMs: 0,
      reasonCodes: shadowReasons,
    };
  }

  return {
    toolId: window.toolId,
    nextState: 'closed',
    routingDirective: 'execute_primary',
    ...rates,
    cooldownRemainingMs: 0,
    reasonCodes: [],
  };
}
