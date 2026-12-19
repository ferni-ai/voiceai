import { describe, expect, it, vi } from 'vitest';
import {
  reportDone,
  type OwnerReport,
  type OwnerReportStore,
  type ReportSenders,
  type StoredReport,
} from '../index.js';

const NOW = new Date('2026-12-12T23:00:00Z');

const report = (over: Partial<OwnerReport> = {}): OwnerReport => ({
  userId: 'user-fictional-1',
  source: 'workflow',
  sourceId: 'run-1',
  headline: 'Your Sunday plan ran: three reminders set.',
  needsYou: false,
  ...over,
});

function memoryStore(): OwnerReportStore & { rows: Map<string, StoredReport> } {
  const rows = new Map<string, StoredReport>();
  return {
    rows,
    claim: async (r, key, now) => {
      if (rows.has(key)) return null;
      const stored: StoredReport = { ...r, key, at: now.toISOString(), told: null };
      rows.set(key, stored);
      return stored;
    },
    markTold: async (_userId, key, channel) => {
      const row = rows.get(key);
      if (row) rows.set(key, { ...row, told: channel });
    },
    between: async () => [...rows.values()],
  };
}

function senders(over: Partial<ReportSenders> = {}): ReportSenders {
  return {
    text: vi.fn(async () => true),
    push: vi.fn(async () => true),
    quiet: vi.fn(async () => false),
    textOn: () => true,
    ...over,
  };
}

const deps = (store: OwnerReportStore, s: ReportSenders, enabled = true) => ({
  store,
  senders: s,
  now: () => NOW,
  enabled,
});

describe('reportDone', () => {
  it('does nothing while reports are off for this person', async () => {
    const store = memoryStore();
    const s = senders();
    expect(await reportDone(report(), deps(store, s, false))).toBe('off');
    expect(store.rows.size).toBe(0);
    expect(s.push).not.toHaveBeenCalled();
  });

  it('pushes news once, and a second report of the same run sends nothing', async () => {
    const store = memoryStore();
    const s = senders();
    expect(await reportDone(report(), deps(store, s))).toBe('push');
    expect(await reportDone(report(), deps(store, s))).toBe('already');
    expect(s.push).toHaveBeenCalledTimes(1);
    expect(s.text).not.toHaveBeenCalled();
    expect([...store.rows.values()][0]?.told).toBe('push');
  });

  it('texts when it needs them, and falls back to a push when the text does not go', async () => {
    const store = memoryStore();
    const texted = senders();
    expect(await reportDone(report({ needsYou: true }), deps(store, texted))).toBe('text');
    expect(texted.push).not.toHaveBeenCalled();

    const noText = senders({ text: vi.fn(async () => false) });
    const r = report({ needsYou: true, sourceId: 'run-2' });
    expect(await reportDone(r, deps(store, noText))).toBe('push');
  });

  it('holds every send in quiet hours but keeps the report for the app', async () => {
    const store = memoryStore();
    const s = senders({ quiet: vi.fn(async () => true) });
    expect(await reportDone(report({ needsYou: true }), deps(store, s))).toBe('app');
    expect(s.text).not.toHaveBeenCalled();
    expect(s.push).not.toHaveBeenCalled();
    expect(store.rows.size).toBe(1);
  });

  it('keeps the report for the app when every channel fails or throws', async () => {
    const store = memoryStore();
    const errors: string[] = [];
    const s = senders({ push: vi.fn(async () => Promise.reject(new Error('fcm down'))) });
    const result = await reportDone(report(), {
      ...deps(store, s),
      onSendError: (channel) => errors.push(channel),
    });
    expect(result).toBe('app');
    expect(errors).toEqual(['push']);
    expect([...store.rows.values()][0]?.told).toBeNull();
  });

  it('returns the channel when the send went but recording it failed', async () => {
    const store = memoryStore();
    store.markTold = vi.fn(async () => Promise.reject(new Error('firestore blip')));
    const errors: string[] = [];
    const s = senders();
    const result = await reportDone(report(), {
      ...deps(store, s),
      onSendError: (channel) => errors.push(channel),
    });
    expect(result).toBe('push');
    expect(errors).toEqual(['push']);
    expect(await reportDone(report(), deps(store, s))).toBe('already');
    expect(s.push).toHaveBeenCalledTimes(1);
  });

  it('treats a quiet-hours read that throws as quiet, keeping the report', async () => {
    const store = memoryStore();
    const s = senders({ quiet: vi.fn(async () => Promise.reject(new Error('no user doc'))) });
    expect(await reportDone(report(), deps(store, s))).toBe('app');
    expect(s.push).not.toHaveBeenCalled();
    expect(store.rows.size).toBe(1);
  });

  it('stores the cleaned line and sends nothing for an empty headline', async () => {
    const store = memoryStore();
    const s = senders();
    expect(await reportDone(report({ headline: ' ' }), deps(store, s))).toBe('empty');
    await reportDone(report({ headline: 'Done — all set' }), deps(store, s));
    expect([...store.rows.values()][0]?.headline).toBe('Done, all set');
    expect(s.push).toHaveBeenCalledWith(expect.anything(), 'Done, all set');
  });
});
