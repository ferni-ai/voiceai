import { describe, expect, it, vi } from 'vitest';
import { fetchWearableDailySummary } from '../../../services/wearable-integration/real-adapters.js';
import { syncPlaidTransactionsPage, verifyPlaidWebhookEnvelope } from '../services/plaid-sync.js';

describe('wearable real adapters', () => {
  it('normalizes Oura v2 sleep and readiness scores', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('daily_sleep')) {
        return new Response(JSON.stringify({ data: [{ score: 86 }] }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          data: [{ score: 82, contributors: { hrv_balance: 74, resting_heart_rate: 54 } }],
        }),
        { status: 200 }
      );
    });
    const res = await fetchWearableDailySummary('oura', 'tok', '2026-12-16', fetchMock);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.summary.sleepScore).toBe(86);
      expect(res.summary.recoveryScore).toBe(82);
      expect(res.summary.restingHr).toBe(54);
    }
  });

  it('normalizes Whoop v1 recovery and HRV', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            records: [
              { score: { recovery_score: 79, hrv_rmssd_milli: 68.4, resting_heart_rate: 51 } },
            ],
          }),
          { status: 200 }
        )
    );
    const res = await fetchWearableDailySummary('whoop', 'tok', '2026-12-16', fetchMock);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.summary.recoveryScore).toBe(79);
      expect(res.summary.hrvMs).toBe(68.4);
    }
  });

  it('normalizes Garmin Health dailies and flags 401 as unauthorized', async () => {
    const okFetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify([
            {
              sleepingSeconds: 27000,
              bodyBatteryChargedValue: 72,
              restingHeartRateInBeatsPerMinute: 56,
              steps: 9420,
              activeKilocalories: 610,
            },
          ]),
          { status: 200 }
        )
    );
    const ok = await fetchWearableDailySummary('garmin', 'tok', '2026-12-16', okFetch);
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.summary.sleepHours).toBe(7.5);
      expect(ok.summary.steps).toBe(9420);
    }

    const unauthFetch = vi.fn(async () => new Response('expired', { status: 401 }));
    const fail = await fetchWearableDailySummary('garmin', 'bad', '2026-12-16', unauthFetch);
    expect(fail).toEqual({ ok: false, reason: 'unauthorized', status: 401 });
  });
});

describe('plaid cursor sync and webhook verification', () => {
  it('pages /transactions/sync with cursor and parses deltas', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            added: [
              {
                transaction_id: 'tx1',
                account_id: 'acc1',
                amount: 14.5,
                date: '2026-12-16',
                name: 'Coffee',
              },
            ],
            modified: [],
            removed: [{ transaction_id: 'tx0' }],
            next_cursor: 'cur_2',
            has_more: false,
          }),
          { status: 200 }
        )
    );
    const page = await syncPlaidTransactionsPage({
      baseUrl: 'https://sandbox.plaid.com',
      clientId: 'cid',
      secret: 'sec',
      accessToken: 'at',
      cursor: 'cur_1',
      fetchImpl: fetchMock,
    });
    expect(page.ok).toBe(true);
    expect(page.added).toHaveLength(1);
    expect(page.removedIds).toEqual(['tx0']);
    expect(page.nextCursor).toBe('cur_2');
  });

  it('rejects missing JWT and classifies valid Plaid webhooks', () => {
    expect(
      verifyPlaidWebhookEnvelope(undefined, {
        webhook_type: 'TRANSACTIONS',
        webhook_code: 'SYNC_UPDATES_AVAILABLE',
        item_id: 'item_1',
      }).accepted
    ).toBe(false);

    const syncVerdict = verifyPlaidWebhookEnvelope('hdr.pay.sig', {
      webhook_type: 'TRANSACTIONS',
      webhook_code: 'SYNC_UPDATES_AVAILABLE',
      item_id: 'item_1',
    });
    expect(syncVerdict).toMatchObject({ accepted: true, action: 'trigger_sync', itemId: 'item_1' });

    const reauthVerdict = verifyPlaidWebhookEnvelope('hdr.pay.sig', {
      webhook_type: 'ITEM',
      webhook_code: 'PENDING_EXPIRATION',
      item_id: 'item_1',
    });
    expect(reauthVerdict).toMatchObject({ accepted: true, action: 'mark_reauth_required' });
  });
});
