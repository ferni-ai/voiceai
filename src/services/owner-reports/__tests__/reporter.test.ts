import { afterEach, describe, expect, it, vi } from 'vitest';
import { reportToOwner, useOwnerReporter } from '../reporter.js';
import type { OwnerReport } from '../owner-report.js';

const report: OwnerReport = {
  userId: 'user-1',
  source: 'workflow',
  sourceId: 'exec-1',
  headline: 'Your "Morning lights" routine ran.',
  needsYou: false,
};

describe('reportToOwner', () => {
  afterEach(() => useOwnerReporter(async () => undefined));

  it('goes nowhere and succeeds before a reporter is registered', async () => {
    expect(await reportToOwner(report)).toBe(true);
  });

  it('hands the report to the registered reporter', async () => {
    const fn = vi.fn(async () => 'push');
    useOwnerReporter(fn);
    expect(await reportToOwner(report)).toBe(true);
    expect(fn).toHaveBeenCalledWith(report);
  });

  it('returns false instead of throwing when the reporter fails', async () => {
    useOwnerReporter(async () => {
      throw new Error('down');
    });
    expect(await reportToOwner(report)).toBe(false);
  });
});
