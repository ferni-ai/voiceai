import { describe, expect, it, vi } from 'vitest';
import type { OwnerReport, OwnerReportStore, ReportSenders } from '../../owner-reports/index.js';
import { reportTextOn, tellOwnerDone } from '../owner-report-senders.js';

const report: OwnerReport = {
  userId: 'user-fictional-2',
  source: 'routine',
  sourceId: 'morning-stretch-2026-12-12',
  headline: 'Your morning stretch reminder went out at 7.',
  needsYou: false,
};

function store(): OwnerReportStore {
  return {
    claim: vi.fn(async (r, key, now) => ({ ...r, key, at: now.toISOString(), told: null })),
    markTold: vi.fn(async () => undefined),
    between: vi.fn(async () => []),
  };
}

const senders = (): ReportSenders => ({
  text: vi.fn(async () => true),
  push: vi.fn(async () => true),
  quiet: vi.fn(async () => false),
  textOn: () => false,
});

describe('tellOwnerDone', () => {
  it('stores and sends nothing with DONE_REPORTS off', async () => {
    const st = store();
    const s = senders();
    const result = await tellOwnerDone(report, { store: st, senders: s, env: {} });
    expect(result).toBe('off');
    expect(st.claim).not.toHaveBeenCalled();
    expect(s.push).not.toHaveBeenCalled();
  });

  it('tells once by push with DONE_REPORTS on', async () => {
    const st = store();
    const s = senders();
    const result = await tellOwnerDone(report, {
      store: st,
      senders: s,
      env: { DONE_REPORTS: 'on' },
    });
    expect(result).toBe('push');
    expect(st.markTold).toHaveBeenCalledWith(report.userId, expect.any(String), 'push');
  });

  it('says failed, never throws, when the store is down', async () => {
    const result = await tellOwnerDone(report, {
      store: null,
      senders: senders(),
      env: { DONE_REPORTS: 'on' },
    });
    expect(result).toBe('failed');
  });

  it('never throws when the claim itself throws', async () => {
    const st = store();
    st.claim = vi.fn(async () => Promise.reject(new Error('firestore unavailable')));
    const result = await tellOwnerDone(report, {
      store: st,
      senders: senders(),
      env: { DONE_REPORTS: 'on' },
    });
    expect(result).toBe('failed');
  });
});

describe('reportTextOn', () => {
  it('texts reports only where member texts are on (CALL_RESULT_TEXT)', () => {
    expect(reportTextOn({})).toBe(false);
    expect(reportTextOn({ CALL_RESULT_TEXT: 'on' })).toBe(true);
  });
});
