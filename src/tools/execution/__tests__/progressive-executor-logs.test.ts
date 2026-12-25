/**
 * executeWithProgressiveFeedback logs a failing tool once. A tool error can quote the
 * caller (a search, a name), so the line carries the error class, never its message
 * (#4949). The row names the line it must see, so it cannot pass by never logging.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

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
vi.mock('../circuit-breaker.js', () => ({
  circuitBreaker: {
    shouldSkip: () => false,
    recordSuccess: () => undefined,
    recordFailure: () => undefined,
    recordLatency: () => undefined,
  },
}));

const { executeWithProgressiveFeedback } = await import('../progressive-executor.js');

const SENTINEL = 'side effects of the pills Dolores takes';

beforeEach(() => {
  h.logged.length = 0;
});

describe('executeWithProgressiveFeedback failure log', () => {
  it('carries the error class, not the caller words', async () => {
    const result = await executeWithProgressiveFeedback('rowSearchTool', () =>
      Promise.reject(new TypeError(`search failed for "${SENTINEL}"`))
    );
    expect(result.success).toBe(false);

    const lines = h.logged
      .filter((a) => a[1] === 'Tool execution failed')
      .map((a) => a[0] as Record<string, unknown>);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      toolName: 'rowSearchTool',
      error: 'TypeError',
      isTimeout: false,
    });
    expect(JSON.stringify(h.logged)).not.toContain(SENTINEL);
  });
});
