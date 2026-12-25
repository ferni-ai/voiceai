/**
 * Half-open recovery count (CIRCUIT_HALF_OPEN_FRESH_COUNT, issue #6242).
 *
 * A success while the breaker was still closed must not count towards closing it again
 * after it opens: with the flag on, half-open needs successThreshold fresh successes.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { CircuitBreaker } from '../circuit-breaker.js';

const fail = async (): Promise<never> => {
  throw new Error('upstream down');
};
const ok = async (): Promise<string> => 'ok';

/** One success while closed, then enough failures to open, then wait into half-open. */
async function openAfterEarlierSuccess(): Promise<CircuitBreaker> {
  const breaker = new CircuitBreaker('half-open-count', {
    failureThreshold: 2,
    resetTimeout: 1000,
    successThreshold: 2,
  });
  await breaker.execute(ok);
  await expect(breaker.execute(fail)).rejects.toThrow();
  await expect(breaker.execute(fail)).rejects.toThrow();
  expect(breaker.getStats().state).toBe('open');
  vi.advanceTimersByTime(1100);
  return breaker;
}

describe('CircuitBreaker half-open success count', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('flag on: one half-open success keeps it half-open, the second closes it', async () => {
    vi.useFakeTimers();
    vi.stubEnv('CIRCUIT_HALF_OPEN_FRESH_COUNT', 'on');
    const breaker = await openAfterEarlierSuccess();

    await breaker.execute(ok);
    expect(breaker.getStats().state).toBe('half-open');

    await breaker.execute(ok);
    expect(breaker.getStats().state).toBe('closed');
  });

  it('flag off: the earlier success still counts, so one half-open success closes it', async () => {
    vi.useFakeTimers();
    vi.stubEnv('CIRCUIT_HALF_OPEN_FRESH_COUNT', 'off');
    const breaker = await openAfterEarlierSuccess();

    await breaker.execute(ok);
    expect(breaker.getStats().state).toBe('closed');
  });
});
