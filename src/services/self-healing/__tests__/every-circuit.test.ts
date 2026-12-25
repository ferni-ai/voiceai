/**
 * The health pages list every circuit breaker once CIRCUITS_ALL_ON_HEALTH_PAGES=on: the
 * self-healing ones, plus the utils/circuit-breaker ones in the same row shape.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getCircuitBreaker, resetAllCircuitBreakers } from '../../../utils/circuit-breaker.js';
import { createCircuitBreaker } from '../circuit-breaker.js';
import { getEveryCircuitStats } from '../every-circuit.js';

const ON = { CIRCUITS_ALL_ON_HEALTH_PAGES: 'on' };
const fail = () => Promise.reject(new Error('provider down'));
const names = (env: Record<string, string>) => getEveryCircuitStats(env).map((row) => row.name);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2030-01-01T00:00:00Z'));
});
afterEach(() => {
  resetAllCircuitBreakers();
  vi.useRealTimers();
});

describe('getEveryCircuitStats', () => {
  it('off: only the self-healing breakers, as before', () => {
    createCircuitBreaker('test-health-own', { onStateChange: () => {} });
    getCircuitBreaker('test-utils-mail');
    expect(names({})).toContain('test-health-own');
    expect(names({})).not.toContain('test-utils-mail');
  });

  it('on: a utils breaker is listed too, in the self-healing row shape', async () => {
    const breaker = getCircuitBreaker('test-utils-pay', {
      failureThreshold: 2,
      resetTimeout: 1000,
    });
    await breaker.execute(async () => 'ok');
    await expect(breaker.execute(fail)).rejects.toThrow();
    vi.advanceTimersByTime(500);
    await expect(breaker.execute(fail)).rejects.toThrow();

    const row = getEveryCircuitStats(ON).find((r) => r.name === 'test-utils-pay');
    expect(row).toEqual({
      name: 'test-utils-pay',
      state: 'open',
      failures: 2,
      successes: 1,
      lastFailureTime: Date.parse('2030-01-01T00:00:00.500Z'),
      lastStateChange: Date.parse('2030-01-01T00:00:00.500Z'),
      totalRequests: 3,
      totalFailures: 2,
      totalSuccesses: 1,
    });
  });

  it('on: half-open is spelled half_open, as the pages expect', async () => {
    const breaker = getCircuitBreaker('test-utils-sms', {
      failureThreshold: 1,
      resetTimeout: 1000,
    });
    await expect(breaker.execute(fail)).rejects.toThrow();
    vi.advanceTimersByTime(1000);
    let stateDuringCall: string | undefined;
    await breaker.execute(async () => {
      stateDuringCall = getEveryCircuitStats(ON).find((r) => r.name === 'test-utils-sms')?.state;
    });
    expect(stateDuringCall).toBe('half_open');
  });

  it('on: a name in both registries is listed once, from self-healing', async () => {
    createCircuitBreaker('test-shared-name', { onStateChange: () => {} });
    await getCircuitBreaker('test-shared-name').execute(async () => 'ok');
    const rows = getEveryCircuitStats(ON).filter((r) => r.name === 'test-shared-name');
    expect(rows).toHaveLength(1);
    expect(rows[0].totalRequests).toBe(0); // the unused self-healing one, not the utils one
  });
});
