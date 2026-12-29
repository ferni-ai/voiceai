/**
 * SMS_DELIVERY_RECEIPTS: what a carrier did with each outbound text.
 *
 * Every send asks Twilio for receipts (external-apis/twilio-callback-url.ts); the signed
 * sms-status webhook lands here. One doc per message, `sms_receipts/{MessageSid}`, holding
 * only the status and Twilio's error code (never the number or the words), kept 30 days
 * (TTL on expireAt). Receipts can arrive out of order, so a later status never steps back
 * ("sent" after "delivered" is ignored). A failure is logged with its code, so a text that
 * was filtered (30007) or blocked as unregistered (30034) is seen, not counted as sent.
 *
 * @module services/outreach/webhooks/sms-receipts
 */

import { flagOn, type Env } from '../../../config/env-flag.js';
import { getFirestoreDb } from '../../../utils/firestore-utils.js';
import { createLogger } from '../../../utils/safe-logger.js';

const log = createLogger({ module: 'sms-receipts' });

const SMS_RECEIPTS_COLLECTION = 'sms_receipts';
const KEEP_MS = 30 * 24 * 60 * 60 * 1000;

/** How far along a text is; a terminal status outranks every other. */
const RANK: Record<string, number> = {
  accepted: 0,
  scheduled: 0,
  queued: 1,
  sending: 2,
  sent: 3,
  delivered: 4,
  read: 5,
  undelivered: 6,
  failed: 6,
  canceled: 6,
};

export type SmsDeliveryStatus = 'sent' | 'delivered' | 'failed';

/** Twilio's MessageStatus as the delivery tracker counts it. */
export function smsDeliveryStatus(status: string | undefined): SmsDeliveryStatus {
  if (status === 'delivered' || status === 'read') return 'delivered';
  if (status === 'failed' || status === 'undelivered') return 'failed';
  return 'sent';
}

interface SmsReceipt {
  status: string;
  errorCode: string | null;
  updatedAt: number;
  expireAt: Date;
}

/** May `next` replace `current`? Never a step back; an unknown status never overwrites. */
function receiptAdvances(current: string | undefined, next: string): boolean {
  const to = RANK[next];
  if (to === undefined) return false;
  return current === undefined || to >= (RANK[current] ?? -1);
}

interface ReceiptStore {
  runTransaction<T>(fn: (tx: ReceiptTx) => Promise<T>): Promise<T>;
  collection(name: string): { doc(id: string): unknown };
}
interface ReceiptTx {
  get(ref: unknown): Promise<{ exists: boolean; data(): Partial<SmsReceipt> | undefined }>;
  set(ref: unknown, data: SmsReceipt): unknown;
}

/**
 * Store a signed receipt. Never throws: a receipt that can't be stored is logged and the
 * webhook still answers Twilio. False when off, unreadable, or not newer than what is stored.
 */
export async function recordSmsReceipt(
  receipt: { MessageSid?: string; MessageStatus?: string; ErrorCode?: string },
  env: Env = process.env,
  db: ReceiptStore | null = getFirestoreDb(),
  now: number = Date.now()
): Promise<boolean> {
  if (!flagOn('SMS_DELIVERY_RECEIPTS', env)) return false;
  const sid = receipt.MessageSid ?? '';
  const status = receipt.MessageStatus ?? '';
  if (!/^(SM|MM)[0-9a-f]{32}$/i.test(sid) || RANK[status] === undefined) return false;
  const errorCode = receipt.ErrorCode || null;
  if (smsDeliveryStatus(status) === 'failed') {
    log.warn({ messageSid: sid, status, errorCode }, 'SMS_NOT_DELIVERED');
  }
  if (!db) return false;
  try {
    const ref = db.collection(SMS_RECEIPTS_COLLECTION).doc(sid);
    return await db.runTransaction(async (tx) => {
      const current = (await tx.get(ref)).data()?.status;
      if (!receiptAdvances(current, status)) return false;
      tx.set(ref, { status, errorCode, updatedAt: now, expireAt: new Date(now + KEEP_MS) });
      return true;
    });
  } catch (error) {
    log.error({ messageSid: sid, error: String(error) }, 'SMS receipt not stored');
    return false;
  }
}
