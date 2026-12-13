import { describe, expect, it, vi } from 'vitest';
import type { OwnerReportStore, StoredReport } from '../../owner-reports/index.js';
import { runDailyNotes, type DailyNoteDeps } from '../owner-report-daily-note.js';

const SEVEN_PM_NY = new Date('2026-12-14T00:30:00Z');

const finished: StoredReport = {
  userId: 'user-1',
  source: 'workflow',
  sourceId: 'exec-1',
  headline: 'Your "Lights" routine ran.',
  needsYou: false,
  key: 'workflow_exec-1',
  at: '2026-12-13T15:00:00.000Z',
  told: 'push',
};

function deps(over: Partial<DailyNoteDeps> = {}) {
  const between = vi.fn<OwnerReportStore['between']>(() => Promise.resolve([finished]));
  const tell = vi.fn<DailyNoteDeps['tell']>(() => Promise.resolve('push'));
  const d: DailyNoteDeps = {
    holders: () => Promise.resolve(['user-1']),
    held: () => Promise.resolve(false),
    zoneOf: () => Promise.resolve('America/New_York'),
    store: { claim: vi.fn(), markTold: vi.fn(), between },
    tell,
    now: SEVEN_PM_NY,
    ...over,
  };
  return { d, between, tell };
}

describe('runDailyNotes', () => {
  it('tells each holder at 7pm their time what finished today', async () => {
    const { d, between, tell } = deps();
    const run = await runDailyNotes(d);
    expect(between).toHaveBeenCalledWith('user-1', new Date('2026-12-13T05:00:00Z'), SEVEN_PM_NY);
    expect(tell).toHaveBeenCalledWith({
      userId: 'user-1',
      source: 'note',
      sourceId: '2026-12-13',
      headline: 'Here\'s what I did today. Your "Lights" routine ran.',
      needsYou: false,
    });
    expect(run).toEqual({ considered: 1, eligible: 1, sent: 1, skippedBy: {} });
  });

  it('sends nothing outside 7pm, without a zone, on an empty day, or while held', async () => {
    const cases: Array<[Partial<DailyNoteDeps>, string]> = [
      [{ now: new Date('2026-12-13T20:00:00Z') }, 'not-7pm'],
      [{ zoneOf: () => Promise.resolve(undefined) }, 'no-timezone'],
      [{ held: () => Promise.resolve(true) }, 'minor-care'],
    ];
    for (const [over, reason] of cases) {
      const { d, tell } = deps(over);
      const run = await runDailyNotes(d);
      expect(tell).not.toHaveBeenCalled();
      expect(run.skippedBy).toEqual({ [reason]: 1 });
    }
    const empty = deps();
    empty.between.mockResolvedValue([]);
    expect((await runDailyNotes(empty.d)).skippedBy).toEqual({ 'nothing-today': 1 });
    expect(empty.tell).not.toHaveBeenCalled();
  });

  it('counts a note already sent today, and keeps going past one person failing', async () => {
    const { d, tell } = deps({ holders: () => Promise.resolve(['user-1', 'user-2']) });
    tell.mockResolvedValueOnce('already').mockRejectedValueOnce(new Error('down'));
    const run = await runDailyNotes(d);
    expect(run).toEqual({
      considered: 2,
      eligible: 1,
      sent: 0,
      skippedBy: { already: 1, error: 1 },
    });
  });
});
