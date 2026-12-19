import { describe, expect, it } from 'vitest';
import {
  evaluateToolDriftBreaker,
  type ToolDriftTelemetryWindow,
} from '../tool-drift-circuit-breaker.js';

describe('evaluateToolDriftBreaker', () => {
  const nowMs = 1_750_000_000_000;

  it('keeps circuit closed and executes primary tool when telemetry is healthy', () => {
    const window: ToolDriftTelemetryWindow = {
      toolId: 'calendar.create_event',
      currentState: 'closed',
      totalInvocations: 40,
      schemaValidationFailures: 0,
      emptyOrMalformedResults: 1,
      consecutiveFailures: 0,
      currentP95LatencyMs: 210,
      baselineP95LatencyMs: 180,
      openedAtMs: null,
      nowMs,
    };

    const decision = evaluateToolDriftBreaker(window);
    expect(decision.nextState).toBe('closed');
    expect(decision.routingDirective).toBe('execute_primary');
    expect(decision.reasonCodes).toEqual([]);
  });

  it('shifts into degraded_shadow when schema drift or latency regression crosses warning thresholds', () => {
    const window: ToolDriftTelemetryWindow = {
      toolId: 'weather.forecast',
      currentState: 'closed',
      totalInvocations: 20,
      schemaValidationFailures: 2,
      emptyOrMalformedResults: 0,
      consecutiveFailures: 1,
      currentP95LatencyMs: 420,
      baselineP95LatencyMs: 180,
      openedAtMs: null,
      nowMs,
    };

    const decision = evaluateToolDriftBreaker(window);
    expect(decision.nextState).toBe('degraded_shadow');
    expect(decision.routingDirective).toBe('shadow_and_fallback');
    expect(decision.reasonCodes).toContain('SCHEMA_DRIFT_ELEVATED');
    expect(decision.reasonCodes).toContain('P95_LATENCY_REGRESSION_ELEVATED');
  });

  it('trips open immediately on critical schema drift or consecutive failure streak', () => {
    const window: ToolDriftTelemetryWindow = {
      toolId: 'gmail.send_draft',
      currentState: 'closed',
      totalInvocations: 20,
      schemaValidationFailures: 5,
      emptyOrMalformedResults: 0,
      consecutiveFailures: 5,
      currentP95LatencyMs: 200,
      baselineP95LatencyMs: 200,
      openedAtMs: null,
      nowMs,
    };

    const decision = evaluateToolDriftBreaker(window);
    expect(decision.nextState).toBe('open');
    expect(decision.routingDirective).toBe('route_fallback_only');
    expect(decision.reasonCodes).toContain('SCHEMA_DRIFT_CRITICAL');
    expect(decision.reasonCodes).toContain('CONSECUTIVE_FAILURE_STREAK');
  });

  it('holds open during cooldown and transitions to half_open probe once cooldown elapses', () => {
    const stillCooling = evaluateToolDriftBreaker({
      toolId: 'spotify.play',
      currentState: 'open',
      totalInvocations: 10,
      schemaValidationFailures: 0,
      emptyOrMalformedResults: 0,
      consecutiveFailures: 0,
      currentP95LatencyMs: 150,
      baselineP95LatencyMs: 150,
      openedAtMs: nowMs - 20_000,
      nowMs,
    });
    expect(stillCooling.nextState).toBe('open');
    expect(stillCooling.cooldownRemainingMs).toBe(40_000);

    const readyToProbe = evaluateToolDriftBreaker({
      toolId: 'spotify.play',
      currentState: 'open',
      totalInvocations: 10,
      schemaValidationFailures: 0,
      emptyOrMalformedResults: 0,
      consecutiveFailures: 0,
      currentP95LatencyMs: 150,
      baselineP95LatencyMs: 150,
      openedAtMs: nowMs - 65_000,
      nowMs,
    });
    expect(readyToProbe.nextState).toBe('half_open');
    expect(readyToProbe.routingDirective).toBe('probe_single_request');
  });
});
