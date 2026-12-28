/**
 * Durable Firestore SMS Reply Rate-Limit Store (`SMS_RATE_LIMIT_FIRESTORE=on`).
 *
 * Replaces reliance on volatile in-process Maps with transactional Firestore
 * persistence in `sms_rate_limits/{userId}` so hourly SMS caps and AI-reminder
 * cooldowns survive cold starts and multi-instance scaling.
 *
 * Registered in `services/platform/user-stores.ts` (GDPR erasure -> 0 residual
 * docs) and `services/platform/user-records-owned-elsewhere.ts` /
 * `user-records-export.ts` (user data export).
 *
 * Logs counts and reason codes only — never phone numbers or message text.
 *
 * @module services/outreach/sms-reply-store
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { getFirestoreDb } from '../../utils/firestore-utils.js';
import { cleanForFirestore, safeSet } from '../../utils/safe-firestore.js';
import { createLogger } from '../../utils/safe-logger.js';
import { RATE_LIMITS } from '../messaging/policy.js';

const log = createLogger({ module: 'SmsReplyStore' });

const SMS_RATE_LIMITS_COLLECTION = 'sms_rate_limits';
const SMS_REPLY_HOURLY_CAP = RATE_LIMITS.reply.perHour;
const SMS_REPLY_WINDOW_MS = 3_600_000;
const SMS_AI_REMINDER_EVERY_MS = 3 * 3_600_000;

interface SmsRateLimitCheckResult {
  enforced: boolean;
  allowed: boolean;
  count: number;
  cap: number;
  resetAtMs?: number;
  reason: 'flag_off' | 'ok' | 'rate_limited' | 'store_error';
}

interface SmsReplyRateLimitStore {
  checkAndReserveReply(
    userId: string,
    nowMs?: number,
    cap?: number
  ): Promise<SmsRateLimitCheckResult>;
  shouldSendAiReminder(userId: string, nowMs?: number): Promise<boolean>;
  recordAiReminderSent(userId: string, nowMs?: number): Promise<void>;
}

interface SmsRateLimitDoc {
  userId?: string;
  recentReplyEpochs?: unknown;
  remindedAtMs?: unknown;
}

function parseEpochs(raw: unknown, cutoffMs: number): number[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (v): v is number => typeof v === 'number' && Number.isFinite(v) && v >= cutoffMs
  );
}

/**
 * Create a Firestore-backed SMS reply rate-limit store with zero in-process
 * per-caller state (every decision reads and writes `sms_rate_limits/{userId}`).
 */
function createFirestoreSmsReplyStore(
  dbOverride?: FirebaseFirestore.Firestore | null
): SmsReplyRateLimitStore {
  const resolveDb = (): FirebaseFirestore.Firestore | null =>
    dbOverride !== undefined ? dbOverride : getFirestoreDb();

  return {
    async checkAndReserveReply(
      userId: string,
      nowMs: number = Date.now(),
      cap: number = SMS_REPLY_HOURLY_CAP
    ): Promise<SmsRateLimitCheckResult> {
      const db = resolveDb();
      if (!db) {
        log.error(
          { event: 'SMS_RATE_LIMIT_STORE_UNAVAILABLE', cap },
          'Firestore unavailable for SMS rate limit; failing closed'
        );
        return { enforced: true, allowed: false, count: cap, cap, reason: 'store_error' };
      }

      const ref = db.collection(SMS_RATE_LIMITS_COLLECTION).doc(userId);
      const cutoffMs = nowMs - SMS_REPLY_WINDOW_MS;

      try {
        const decision = await db.runTransaction(async (tx) => {
          const snap = await tx.get(ref);
          const data = (snap.exists ? snap.data() : undefined) as SmsRateLimitDoc | undefined;
          const recent = parseEpochs(data?.recentReplyEpochs, cutoffMs);

          if (recent.length >= cap) {
            const oldest = Math.min(...recent);
            return {
              enforced: true,
              allowed: false,
              count: recent.length,
              cap,
              resetAtMs: oldest + SMS_REPLY_WINDOW_MS,
              reason: 'rate_limited' as const,
            };
          }

          const nextEpochs = [...recent, nowMs];
          const payload = cleanForFirestore({
            userId,
            recentReplyEpochs: nextEpochs,
            count: nextEpochs.length,
            updatedAt: new Date(nowMs).toISOString(),
            expireAt: new Date(nowMs + SMS_REPLY_WINDOW_MS),
          });
          tx.set(ref, payload, { merge: true });

          return {
            enforced: true,
            allowed: true,
            count: nextEpochs.length,
            cap,
            resetAtMs: nextEpochs[0] + SMS_REPLY_WINDOW_MS,
            reason: 'ok' as const,
          };
        });

        log.info(
          {
            event: 'SMS_RATE_LIMIT_CHECK',
            allowed: decision.allowed,
            count: decision.count,
            cap: decision.cap,
            reason: decision.reason,
          },
          'Durable SMS rate-limit decision'
        );

        return decision;
      } catch (error) {
        log.error(
          {
            event: 'SMS_RATE_LIMIT_ERROR',
            errorCode: error instanceof Error ? error.name : 'unknown',
          },
          'Durable SMS rate-limit transaction failed; failing closed'
        );
        return { enforced: true, allowed: false, count: cap, cap, reason: 'store_error' };
      }
    },

    async shouldSendAiReminder(userId: string, nowMs: number = Date.now()): Promise<boolean> {
      const db = resolveDb();
      if (!db) return true;
      try {
        const snap = await db.collection(SMS_RATE_LIMITS_COLLECTION).doc(userId).get();
        const data = (snap.exists ? snap.data() : undefined) as SmsRateLimitDoc | undefined;
        const remindedAt = typeof data?.remindedAtMs === 'number' ? data.remindedAtMs : 0;
        return nowMs - remindedAt >= SMS_AI_REMINDER_EVERY_MS;
      } catch {
        return true;
      }
    },

    async recordAiReminderSent(userId: string, nowMs: number = Date.now()): Promise<void> {
      const db = resolveDb();
      if (!db) return;
      const ref = db.collection(SMS_RATE_LIMITS_COLLECTION).doc(userId);
      await safeSet(
        ref,
        {
          userId,
          remindedAtMs: nowMs,
          updatedAt: new Date(nowMs).toISOString(),
          expireAt: new Date(nowMs + SMS_AI_REMINDER_EVERY_MS),
        },
        { merge: true }
      );
    },
  };
}

/**
 * Flag-gated SMS reply rate-limit entrypoint for `twilio-webhooks.ts`.
 * Returns true immediately when SMS_RATE_LIMIT_FIRESTORE is off (byte-identical parity).
 */
export async function allowDurableSmsReply(
  userId: string,
  opts: {
    db?: FirebaseFirestore.Firestore | null;
    nowMs?: number;
    cap?: number;
    env?: Env;
  } = {}
): Promise<boolean> {
  if (!flagOn('SMS_RATE_LIMIT_FIRESTORE', opts.env ?? process.env)) return true;
  const store = createFirestoreSmsReplyStore(opts.db);
  const result = await store.checkAndReserveReply(userId, opts.nowMs, opts.cap);
  return result.allowed;
}
