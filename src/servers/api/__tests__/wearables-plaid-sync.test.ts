import { createHash, generateKeyPairSync, sign as cryptoSign } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { fetchWearableDailySummary } from '../../../services/wearable-integration/real-adapters.js';
import {
  syncPlaidTransactionsPage,
  verifyPlaidWebhook,
  type PlaidVerificationJwk,
} from '../services/plaid-sync.js';

function createSignedPlaidJwt(params: {
  readonly rawBody: string;
  readonly iat: number;
  readonly kid?: string;
  readonly privateKey: ReturnType<typeof generateKeyPairSync>['privateKey'];
}): string {
  const headerB64 = Buffer.from(
    JSON.stringify({ alg: 'ES256', kid: params.kid ?? 'kid-test-1', typ: 'JWT' }),
    'utf8'
  ).toString('base64url');
  const bodyHash = createHash('sha256').update(params.rawBody, 'utf8').digest('hex');
  const payloadB64 = Buffer.from(
    JSON.stringify({ iat: params.iat, request_body_sha256: bodyHash }),
    'utf8'
  ).toString('base64url');
  const sig = cryptoSign('sha256', Buffer.from(`${headerB64}.${payloadB64}`, 'utf8'), {
    key: params.privateKey,
    dsaEncoding: 'ieee-p1363',
  }).toString('base64url');
  return `${headerB64}.${payloadB64}.${sig}`;
}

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

describe('plaid cursor sync and ES256 webhook verification', () => {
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

  it('verifies ES256 signature, body SHA-256, and 5-minute iat freshness and rejects bad/stale/tampered webhooks', async () => {
    const keyA = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const keyB = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const jwkA = keyA.publicKey.export({ format: 'jwk' }) as PlaidVerificationJwk;
    const resolveKey = async (kid: string) => (kid === 'kid-test-1' ? jwkA : null);
    const nowSec = 1_765_900_000;

    const syncBody = {
      webhook_type: 'TRANSACTIONS',
      webhook_code: 'SYNC_UPDATES_AVAILABLE',
      item_id: 'item_1',
    };
    const syncRaw = JSON.stringify(syncBody);
    const validJwt = createSignedPlaidJwt({
      rawBody: syncRaw,
      iat: nowSec - 30,
      privateKey: keyA.privateKey,
    });

    // Valid signed sync webhook
    const syncVerdict = await verifyPlaidWebhook({
      plaidVerificationHeader: validJwt,
      rawBody: syncRaw,
      body: syncBody,
      nowSec,
      resolveKey,
    });
    expect(syncVerdict).toMatchObject({ accepted: true, action: 'trigger_sync', itemId: 'item_1' });

    // Valid signed reauth webhook
    const reauthBody = {
      webhook_type: 'ITEM',
      webhook_code: 'PENDING_EXPIRATION',
      item_id: 'item_1',
    };
    const reauthRaw = JSON.stringify(reauthBody);
    const reauthJwt = createSignedPlaidJwt({
      rawBody: reauthRaw,
      iat: nowSec - 10,
      privateKey: keyA.privateKey,
    });
    expect(
      await verifyPlaidWebhook({
        plaidVerificationHeader: reauthJwt,
        rawBody: reauthRaw,
        body: reauthBody,
        nowSec,
        resolveKey,
      })
    ).toMatchObject({ accepted: true, action: 'mark_reauth_required' });

    // RED: missing or unsigned header
    expect(
      await verifyPlaidWebhook({
        plaidVerificationHeader: 'hdr.pay.sig',
        rawBody: syncRaw,
        body: syncBody,
        nowSec,
        resolveKey,
      })
    ).toMatchObject({ accepted: false });

    // RED: bad signature (signed with wrong key B)
    const badSigJwt = createSignedPlaidJwt({
      rawBody: syncRaw,
      iat: nowSec - 10,
      privateKey: keyB.privateKey,
    });
    expect(
      await verifyPlaidWebhook({
        plaidVerificationHeader: badSigJwt,
        rawBody: syncRaw,
        body: syncBody,
        nowSec,
        resolveKey,
      })
    ).toEqual({ accepted: false, reason: 'invalid_plaid_signature' });

    // RED: body hash mismatch (raw body tampered after signing)
    expect(
      await verifyPlaidWebhook({
        plaidVerificationHeader: validJwt,
        rawBody: `${syncRaw} `,
        body: syncBody,
        nowSec,
        resolveKey,
      })
    ).toEqual({ accepted: false, reason: 'plaid_body_hash_mismatch' });

    // RED: stale iat (> 5 minutes old)
    const staleJwt = createSignedPlaidJwt({
      rawBody: syncRaw,
      iat: nowSec - 301,
      privateKey: keyA.privateKey,
    });
    expect(
      await verifyPlaidWebhook({
        plaidVerificationHeader: staleJwt,
        rawBody: syncRaw,
        body: syncBody,
        nowSec,
        resolveKey,
      })
    ).toEqual({ accepted: false, reason: 'stale_plaid_webhook_jwt' });
  });
});
