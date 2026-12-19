/**
 * Tool analytics logs a failed tool from the tracker and from trackToolError. A tool
 * error can quote the caller, so both lines carry the error class, never its message
 * (#4949). Each row names the line it must see, so it cannot pass by never logging.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ logged: [] as unknown[][] }));

vi.mock('../../../../utils/safe-logger.js', async (importOriginal) => {
  const capture = (...args: unknown[]) => void h.logged.push(args);
  const logger = { debug: capture, info: capture, warn: capture, error: capture };
  return {
    ...(await importOriginal<typeof import('../../../../utils/safe-logger.js')>()),
    createLogger: () => logger,
    getLogger: () => logger,
  };
});
// No Firestore in a unit row: the analytics stay in memory.
vi.mock('../../../../utils/firebase-admin-app.js', () => ({
  getAdminFirestore: () => {
    throw new Error('no firestore in this row');
  },
}));

const { clearAnalytics, trackToolError, trackToolUsage } = await import('../analytics.js');

const SENTINEL = 'my brother Tomas and his court date in Fresno';

function linesFor(message: string): Array<Record<string, unknown>> {
  return h.logged.filter((a) => a[1] === message).map((a) => a[0] as Record<string, unknown>);
}

beforeEach(() => {
  h.logged.length = 0;
  clearAnalytics();
});

describe('tool analytics failure logs', () => {
  it("the tracker's failure line carries the error class, not the caller words", () => {
    trackToolUsage('rowTool', 'rowDomain').error(new RangeError(`could not save "${SENTINEL}"`));

    const lines = linesFor('Tool execution failed');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ toolId: 'rowTool', domain: 'rowDomain', error: 'RangeError' });
    expect(JSON.stringify(h.logged)).not.toContain(SENTINEL);
  });

  it("trackToolError's line carries the error class, not the caller words", () => {
    trackToolError('rowTool', 'rowDomain', `could not save "${SENTINEL}"`, 12);

    const lines = linesFor('Tool error tracked');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ toolId: 'rowTool', domain: 'rowDomain', error: 'string' });
    expect(JSON.stringify(h.logged)).not.toContain(SENTINEL);
  });
});
