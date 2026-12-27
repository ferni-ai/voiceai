/**
 * Every circuit breaker, for the health and diagnostics pages.
 *
 * The self-healing registry holds only the breakers made with createCircuitBreaker.
 * Most production breakers (Gmail, Stripe, SMS, embeddings, push...) are built on
 * utils/circuit-breaker and live in its own registry. With CIRCUITS_ALL_ON_HEALTH_PAGES=on
 * they are listed here too, in the same row shape. conversation-health keeps reading the
 * self-healing list only, because it shapes what Ferni says about an outage.
 */
import { flagOn, type Env } from '../../config/env-flag.js';
import {
  getAllCircuitBreakerStats,
  type CircuitBreakerStats,
} from '../../utils/circuit-breaker.js';
import { getAllCircuitStats } from './circuit-breaker.js';

export type CircuitRow = ReturnType<typeof getAllCircuitStats>[number];

/** A utils breaker's stats in the self-healing row shape. */
function circuitRowOf(stats: CircuitBreakerStats): CircuitRow {
  return {
    name: stats.name,
    state: stats.state === 'half-open' ? 'half_open' : stats.state,
    failures: stats.failures,
    successes: stats.successes,
    lastFailureTime: stats.lastFailure?.getTime() ?? null,
    lastStateChange: stats.lastStateChange,
    totalRequests: stats.totalCalls,
    totalFailures: stats.totalFailures,
    totalSuccesses: stats.totalSuccesses,
  };
}

/** The self-healing breakers, plus (flag on) every utils breaker not already listed. */
export function getEveryCircuitStats(env: Env = process.env): CircuitRow[] {
  const own = getAllCircuitStats();
  if (!flagOn('CIRCUITS_ALL_ON_HEALTH_PAGES', env)) return own;
  const listed = new Set(own.map((row) => row.name));
  const others = getAllCircuitBreakerStats().filter((stats) => !listed.has(stats.name));
  return [...own, ...others.map(circuitRowOf)];
}
