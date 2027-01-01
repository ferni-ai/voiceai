/** Importing the register module connects reportToOwner to tellOwnerDone. */
import { describe, expect, it, vi } from 'vitest';

const tellOwnerDone = vi.hoisted(() => vi.fn(() => Promise.resolve('push')));
vi.mock('../owner-report-senders.js', () => ({ tellOwnerDone }));

describe('owner-report-register', () => {
  it('routes reports to tellOwnerDone once imported', async () => {
    const { reportToOwner } = await import('../../owner-reports/index.js');
    const report = {
      userId: 'user-1',
      source: 'workflow' as const,
      sourceId: 'exec-1',
      headline: 'Ran.',
      needsYou: false,
    };
    await reportToOwner(report);
    expect(tellOwnerDone).not.toHaveBeenCalled();
    await import('../owner-report-register.js');
    await reportToOwner(report);
    expect(tellOwnerDone).toHaveBeenCalledWith(report);
  });
});
