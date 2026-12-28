/**
 * SMS_DELIVERY_RECEIPTS (#6440): every outbound text asks Twilio for a receipt, and the
 * receipt is stored without the number, never stepping back to an earlier status.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { sendGatedTwilioMessage } from '../../../external-apis/twilio-sms.js';
import { smsReceiptCallbackUrl } from '../../../external-apis/twilio-callback-url.js';
import { recordSmsReceipt, smsDeliveryStatus } from '../sms-receipts.js';

type ReceiptStore = NonNullable<Parameters<typeof recordSmsReceipt>[2]>;
type ReceiptTx = Parameters<Parameters<ReceiptStore['runTransaction']>[0]>[0];
type SmsReceipt = Parameters<ReceiptTx['set']>[1];

const SID = 'SM0123456789abcdef0123456789abcdef';
const ON = { SMS_DELIVERY_RECEIPTS: 'on', APP_URL: 'https://app.ferni.ai' };
const CREDS = {
  TWILIO_ACCOUNT_SID: 'AC00000000000000000000000000000000',
  TWILIO_AUTH_TOKEN: 'test-token',
  TWILIO_PHONE_NUMBER: '+15555550100',
};

function fakeDb(start?: Partial<SmsReceipt>): {
  db: ReceiptStore;
  docs: Map<string, Partial<SmsReceipt>>;
} {
  const docs = new Map<string, Partial<SmsReceipt>>(start ? [[SID, start]] : []);
  const tx: ReceiptTx = {
    get: async (ref) => ({ exists: docs.has(String(ref)), data: () => docs.get(String(ref)) }),
    set: (ref, data) => docs.set(String(ref), data),
  };
  const db: ReceiptStore = {
    collection: () => ({ doc: (id: string) => id }),
    runTransaction: async (fn) => fn(tx),
  };
  return { db, docs };
}

afterEach(() => vi.restoreAllMocks());

describe('the send asks for a receipt', () => {
  it('on: the callback is the signed sms-status webhook on our own origin', () => {
    expect(smsReceiptCallbackUrl(ON)).toBe(
      'https://app.ferni.ai/api/outreach/webhooks/twilio/sms-status'
    );
  });

  it('off: no callback', () => {
    expect(smsReceiptCallbackUrl({ APP_URL: 'https://app.ferni.ai' })).toBeUndefined();
  });

  it.each([
    ['on', ON, 'https://app.ferni.ai/api/outreach/webhooks/twilio/sms-status'],
    ['off', {}, null],
  ])('REST send, flag %s: StatusCallback %s', async (_state, flags, expected) => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ sid: SID }), { status: 201 }));
    const res = await sendGatedTwilioMessage(
      { to: '+15555550142', body: 'hi', userId: 'u1' },
      { env: { ...CREDS, ...flags } }
    );
    expect(res).toMatchObject({ ok: true, sid: SID });
    const form = fetchSpy.mock.calls[0]?.[1]?.body as URLSearchParams;
    expect(form.get('StatusCallback')).toBe(expected);
  });
});

describe('recordSmsReceipt', () => {
  it('stores the status and error code, never the number or the words', async () => {
    const { db, docs } = fakeDb();
    const stored = await recordSmsReceipt(
      { MessageSid: SID, MessageStatus: 'undelivered', ErrorCode: '30007' },
      ON,
      db,
      1_000
    );
    expect(stored).toBe(true);
    expect(docs.get(SID)).toEqual({
      status: 'undelivered',
      errorCode: '30007',
      updatedAt: 1_000,
      expireAt: new Date(1_000 + 30 * 24 * 60 * 60 * 1000),
    });
  });

  it('a late "sent" never steps back over "delivered"', async () => {
    const { db, docs } = fakeDb({ status: 'delivered', errorCode: null });
    expect(await recordSmsReceipt({ MessageSid: SID, MessageStatus: 'sent' }, ON, db)).toBe(false);
    expect(docs.get(SID)?.status).toBe('delivered');
  });

  it('off: nothing is stored', async () => {
    const { db, docs } = fakeDb();
    expect(await recordSmsReceipt({ MessageSid: SID, MessageStatus: 'failed' }, {}, db)).toBe(
      false
    );
    expect(docs.size).toBe(0);
  });

  it('a malformed sid or unknown status is ignored', async () => {
    const { db, docs } = fakeDb();
    expect(await recordSmsReceipt({ MessageSid: '../x', MessageStatus: 'sent' }, ON, db)).toBe(
      false
    );
    expect(await recordSmsReceipt({ MessageSid: SID, MessageStatus: 'weird' }, ON, db)).toBe(false);
    expect(docs.size).toBe(0);
  });

  it('a store failure is logged, never thrown at the webhook', async () => {
    const db: ReceiptStore = {
      collection: () => ({ doc: () => SID }),
      runTransaction: async () => Promise.reject(new Error('unavailable')),
    };
    await expect(
      recordSmsReceipt({ MessageSid: SID, MessageStatus: 'failed' }, ON, db)
    ).resolves.toBe(false);
  });
});

describe('status helpers', () => {
  it('maps Twilio statuses for the delivery tracker', () => {
    expect(smsDeliveryStatus('read')).toBe('delivered');
    expect(smsDeliveryStatus('undelivered')).toBe('failed');
    expect(smsDeliveryStatus('queued')).toBe('sent');
  });

  it('a terminal failure replaces an earlier status', async () => {
    const { db, docs } = fakeDb({ status: 'sent', errorCode: null });
    expect(await recordSmsReceipt({ MessageSid: SID, MessageStatus: 'failed' }, ON, db)).toBe(true);
    expect(docs.get(SID)?.status).toBe('failed');
  });
});

describe('sms_receipts retention', () => {
  it('Firestore deletes receipts on expireAt (TTL field override)', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const file = join(__dirname, '..', '..', '..', '..', '..', 'firestore.indexes.json');
    const { fieldOverrides } = JSON.parse(readFileSync(file, 'utf8')) as {
      fieldOverrides: Array<{ collectionGroup: string; fieldPath: string; ttl?: boolean }>;
    };
    const ttl = fieldOverrides.filter(
      (o) => o.collectionGroup === 'sms_receipts' && o.fieldPath === 'expireAt'
    );
    expect(ttl).toEqual([expect.objectContaining({ ttl: true })]);
  });
});
