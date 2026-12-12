/**
 * executeWithReliability logs a failing tool three ways: the retry line, the final
 * failure line, and the circuit breaker's half-open line. A tool error can quote the
 * caller (a name, a place), so each carries the error class, never its message (#4949).
 * Each row names the lines it must see, so it cannot pass by never logging.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ logged: [] as unknown[][] }));

vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const capture = (...args: unknown[]) => void h.logged.push(args);
  const logger = { debug: capture, info: capture, warn: capture, error: capture };
  return {
    ...(await importOriginal<typeof import('../../../utils/safe-logger.js')>()),
    createLogger: () => logger,
    getLogger: () => logger,
  };
});

const { executeWithReliability, resetReliabilityMetrics } =
  await import('../tool-execution-reliability.js');

const SENTINEL = 'Dolores Ruiz at 14 Larkspur Lane';
// "network" makes the error retryable.
const failing = () => Promise.reject(new Error(`network error looking up ${SENTINEL}`));

function linesFor(message: string): Array<Record<string, unknown>> {
  return h.logged.filter((a) => a[1] === message).map((a) => a[0] as Record<string, unknown>);
}

beforeEach(() => {
  h.logged.length = 0;
  resetReliabilityMetrics();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('executeWithReliability failure logs', () => {
  it('the retry and final failure lines carry the error class, not the caller words', async () => {
    const out = await executeWithReliability('rowLookupTool', failing, {
      retryConfig: { maxRetries: 1, initialDelayMs: 1, maxDelayMs: 1 },
      useCircuitBreaker: false,
      fallbackValue: 'fallback',
    });
    expect(out).toMatchObject({ result: 'fallback', fromFallback: true, retries: 1 });

    const retry = linesFor('🔄 Retrying tool execution');
    const final = linesFor('❌ Tool execution failed after retries');
    expect(retry).toHaveLength(1);
    expect(final).toHaveLength(1);
    expect(retry[0]).toMatchObject({ toolName: 'rowLookupTool', error: 'Error' });
    expect(final[0]).toMatchObject({ toolName: 'rowLookupTool', retries: 1, error: 'Error' });
    expect(JSON.stringify(h.logged)).not.toContain(SENTINEL);
  });

  it("the breaker's half-open line carries the error class, not the caller words", async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    const opts = { retryConfig: { maxRetries: 0 }, useCircuitBreaker: true, fallbackValue: 'fb' };
    // Five failures open the circuit; after the reset window one more runs half-open and fails.
    await Promise.all(
      Array.from({ length: 5 }, () => executeWithReliability('getweather', failing, opts))
    );
    vi.setSystemTime(new Date('2026-01-01T00:01:00Z'));
    await executeWithReliability('getweather', failing, opts);

    const reopened = linesFor('🔴 Circuit breaker re-opened (half-open failure)');
    expect(reopened).toHaveLength(1);
    expect(reopened[0]).toMatchObject({ toolName: 'getweather', error: 'Error' });
    expect(JSON.stringify(h.logged)).not.toContain(SENTINEL);
  });
});
