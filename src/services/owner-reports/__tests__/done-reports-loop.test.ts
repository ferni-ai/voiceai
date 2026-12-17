import { describe, expect, it, vi } from 'vitest';
import {
  buildFinishedWorkReport,
  deliverDailyProgressNote,
  summarizeOwnerReportsForOnIt,
  type OwnerReport,
  type OwnerReportStore,
  type ReportSenders,
  type StoredReport,
} from '../index.js';

function memoryStore(initial: StoredReport[] = []): OwnerReportStore & { rows: StoredReport[] } {
  const rows = [...initial];
  return {
    rows,
    async claim(report: OwnerReport, key: string, now: Date) {
      if (rows.some((r) => r.userId === report.userId && r.key === key)) return null;
      const stored: StoredReport = { ...report, key, at: now.toISOString(), told: null };
      rows.push(stored);
      return stored;
    },
    async markTold(userId: string, key: string, channel) {
      const idx = rows.findIndex((r) => r.userId === userId && r.key === key);
      if (idx >= 0) rows[idx] = { ...rows[idx], told: channel };
    },
    async between(userId: string, from: Date, to: Date) {
      return rows.filter((r) => {
        if (r.userId !== userId) return false;
        const t = Date.parse(r.at);
        return t >= from.getTime() && t < to.getTime();
      });
    },
  };
}

function fakeSenders(overrides: Partial<ReportSenders> = {}): ReportSenders {
  return {
    text: vi.fn(async () => true),
    push: vi.fn(async () => true),
    quiet: vi.fn(async () => false),
    textOn: () => true,
    ...overrides,
  };
}

describe('done-reports loop (PRs 2-4)', () => {
  it('formats workflow, routine, and goal milestone headlines without em dashes or ellipses', () => {
    const wf = buildFinishedWorkReport({
      kind: 'workflow',
      userId: 'u1',
      runId: 'run-1',
      label: 'Sunday prep — week ahead...',
      status: 'completed',
      completedSteps: 3,
    });
    expect(wf.needsYou).toBe(false);
    expect(wf.headline).toContain('Sunday prep, week ahead');
    expect(wf.headline).toContain('3 steps done');
    expect(wf.headline).not.toMatch(/[—–]|\.\.\.|…/);

    const failed = buildFinishedWorkReport({
      kind: 'workflow',
      userId: 'u1',
      runId: 'run-2',
      label: 'Dentist booking',
      status: 'needs_input',
      reason: 'Pick Tuesday or Thursday',
    });
    expect(failed.needsYou).toBe(true);
    expect(failed.headline).toContain('needs your call');

    const routine = buildFinishedWorkReport({
      kind: 'routine',
      userId: 'u1',
      executionId: 'exec-1',
      label: 'Morning stretch',
      status: 'completed',
      actionsRun: 2,
    });
    expect(routine.needsYou).toBe(false);
    expect(routine.headline).toBe('Morning stretch ran: 2 items handled.');

    const goal = buildFinishedWorkReport({
      kind: 'goal',
      userId: 'u1',
      milestoneId: 'ms-5k',
      goalTitle: 'Run a 10k',
      milestoneLabel: 'Completed first 5k',
      percentComplete: 50,
    });
    expect(goal.needsYou).toBe(false);
    expect(goal.headline).toBe('Milestone reached on Run a 10k: Completed first 5k (50% there).');
  });

  it('skips sending the daily note on a quiet day', async () => {
    const store = memoryStore();
    const senders = fakeSenders();
    const res = await deliverDailyProgressNote(
      {
        userId: 'u1',
        dateKey: '2026-12-14',
        windowStart: new Date('2026-12-14T00:00:00Z'),
        windowEnd: new Date('2026-12-14T23:59:59Z'),
      },
      { store, senders, now: () => new Date('2026-12-14T19:00:00Z'), enabled: true }
    );
    expect(res.status).toBe('quiet_day');
    expect(res.note).toBeNull();
    expect(senders.push).not.toHaveBeenCalled();
  });

  it('builds and delivers the daily progress note once per day', async () => {
    const store = memoryStore([
      {
        userId: 'u1',
        source: 'routine',
        sourceId: 'r1',
        key: 'routine_r1',
        headline: 'Morning brief ran: 3 items handled.',
        needsYou: false,
        at: '2026-12-14T08:00:00Z',
        told: 'push',
      },
      {
        userId: 'u1',
        source: 'workflow',
        sourceId: 'w1',
        key: 'workflow_w1',
        headline: 'Dentist booking paused and needs your call.',
        needsYou: true,
        at: '2026-12-14T14:00:00Z',
        told: 'text',
      },
    ]);
    const senders = fakeSenders();
    const deps = { store, senders, now: () => new Date('2026-12-14T19:00:00Z'), enabled: true };
    const first = await deliverDailyProgressNote(
      {
        userId: 'u1',
        dateKey: '2026-12-14',
        windowStart: new Date('2026-12-14T00:00:00Z'),
        windowEnd: new Date('2026-12-14T23:59:59Z'),
        closedFollowUpLabels: ['Sent landlord email'],
        openItemLabels: ['Review Q4 plan'],
      },
      deps
    );
    expect(first.status).toBe('text'); // needsYouCount > 0 -> prefers text
    expect(first.note?.doneCount).toBe(2);
    expect(first.note?.needsYouCount).toBe(1);
    expect(first.note?.openCount).toBe(1);
    expect(first.note?.headline).toContain('Done today:');
    expect(first.note?.headline).toContain('Needs you:');
    expect(first.note?.headline).toContain('Still open: 1 item.');

    // Second run on same dateKey is idempotent ('already')
    const second = await deliverDailyProgressNote(
      {
        userId: 'u1',
        dateKey: '2026-12-14',
        windowStart: new Date('2026-12-14T00:00:00Z'),
        windowEnd: new Date('2026-12-14T23:59:59Z'),
      },
      deps
    );
    expect(second.status).toBe('already');
  });

  it('partitions recent reports into doneToday and needsYou for /api/on-it', () => {
    const now = new Date('2026-12-14T19:00:00Z');
    const summary = summarizeOwnerReportsForOnIt(
      [
        {
          userId: 'u1',
          source: 'routine',
          sourceId: 'r1',
          key: 'routine_r1',
          headline: 'Morning stretch ran.',
          needsYou: false,
          at: '2026-12-14T08:00:00Z',
          told: 'push',
        },
        {
          userId: 'u1',
          source: 'workflow',
          sourceId: 'w1',
          key: 'workflow_w1',
          headline: 'Flight check needs your call.',
          needsYou: true,
          at: '2026-12-14T15:00:00Z',
          told: 'text',
        },
        {
          userId: 'u1',
          source: 'reminder',
          sourceId: 'daily-note-2026-12-14',
          key: 'reminder_daily-note-2026-12-14',
          headline: 'Done today: ...',
          needsYou: false,
          at: '2026-12-14T19:00:00Z',
          told: 'push',
        },
        {
          userId: 'u1',
          source: 'goal',
          sourceId: 'old',
          key: 'goal_old',
          headline: 'Old milestone',
          needsYou: false,
          at: '2026-12-12T10:00:00Z',
          told: 'push',
        },
      ],
      now
    );
    expect(summary.doneToday.map((x) => x.key)).toEqual(['routine_r1']);
    expect(summary.needsYou.map((x) => x.key)).toEqual(['workflow_w1']);
  });
});
