/**
 * Opt-in iOS PushKit VoIP + CallKit incoming coaching rings (`IOS_VOIP_CALLKIT_RING`, off by default).
 *
 * Keeps PushKit VoIP tokens isolated in `push_voip_tokens` (separate from APNs alert tokens
 * in `push_devices`), enforces strict eligibility gates (flag on, explicit user opt-in, not in
 * Focus/DND, not in quiet hours, not in crisis cooldown), sends minimal lock-screen-safe
 * `apns-push-type: voip` pushes to `${APNS_TOPIC}.voip` with short expiration, and forgets dead
 * tokens automatically. Never logs a device token or provider JWT.
 *
 * @module services/voip-ring-push
 */
import { createHash, randomUUID } from 'node:crypto';
import type { Firestore } from '@google-cloud/firestore';
import { SignJWT, importPKCS8 } from 'jose';
import { flagOn, type Env } from '../config/env-flag.js';
import { getFirestoreDb } from '../utils/firestore-utils.js';
import { cleanForFirestore } from '../utils/safe-firestore.js';
import { createLogger } from '../utils/safe-logger.js';
import {
  APNS_ORIGINS,
  apnsConfig,
  http2Transport,
  type ApnsConfig,
  type ApnsEnvironment,
  type ApnsTransport,
} from './apns-sender.js';
import { hadRecentCrisis } from './human-transfer/index.js';

const log = createLogger({ module: 'voip-ring-push' });

const VOIP_TOKENS_COLLECTION = 'push_voip_tokens';
const MAX_VOIP_DEVICES_PER_USER = 8;
const VOIP_EXPIRATION_SECONDS = 30;
const TOKEN_PATTERN = /^[0-9a-f]{64,200}$/;
const BUNDLE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9.-]{0,154}$/;
const APP_VERSION_PATTERN = /^[0-9A-Za-z.+() -]{1,32}$/;
const DEAD_REASONS = new Set(['BadDeviceToken', 'Unregistered', 'DeviceTokenNotForTopic']);
const SAFE_CALLER_TITLE = /^[A-Za-z0-9 .'-]{1,28}$/;

interface VoipTokenRecord {
  userId: string;
  platform: 'ios';
  token: string;
  bundleId: string;
  environment: ApnsEnvironment;
  appVersion: string;
  optedIn: boolean;
  updatedAt: string;
}

export type VoipTokenRegistration = Omit<VoipTokenRecord, 'userId' | 'updatedAt'>;

export interface VoipRingOptions {
  readonly callerName?: string;
  readonly personaId?: string;
  readonly focusActive?: boolean;
  readonly inQuietHours?: boolean;
}

type VoipBlockReason =
  'flag_off' | 'not_opted_in' | 'focus_active' | 'quiet_hours' | 'crisis_cooldown';

export interface VoipRingSendResult {
  readonly sent: number;
  readonly reason: 'sent' | VoipBlockReason | 'not_configured' | 'no_devices' | 'delivery_failed';
}

interface VoipRingDeps {
  readonly db?: Firestore;
  readonly env?: Env;
  readonly config?: ApnsConfig | null;
  readonly transport?: ApnsTransport;
  readonly checkRecentCrisis?: (userId: string) => Promise<boolean>;
  readonly signProviderJwt?: (config: ApnsConfig, nowSec: number) => Promise<string>;
  readonly now?: () => number;
}

const tokenDocId = (token: string): string => createHash('sha256').update(token).digest('hex');

export function isVoipCallkitRingOn(env: Env = process.env): boolean {
  return flagOn('IOS_VOIP_CALLKIT_RING', env);
}

/** Validate POST /api/push/voip-tokens body. */
export function parseVoipTokenRegistration(
  body: unknown
): { ok: true; registration: VoipTokenRegistration } | { ok: false; error: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  if (b.platform !== 'ios') return { ok: false, error: "platform must be 'ios'" };
  const token = typeof b.token === 'string' ? b.token.toLowerCase() : '';
  if (!TOKEN_PATTERN.test(token))
    return { ok: false, error: 'token must be the PushKit VoIP token in hex' };
  if (typeof b.bundleId !== 'string' || !BUNDLE_ID_PATTERN.test(b.bundleId)) {
    return { ok: false, error: 'bundleId is required' };
  }
  if (b.environment !== 'sandbox' && b.environment !== 'production') {
    return { ok: false, error: "environment must be 'sandbox' or 'production'" };
  }
  if (typeof b.appVersion !== 'string' || !APP_VERSION_PATTERN.test(b.appVersion)) {
    return { ok: false, error: 'appVersion is required' };
  }
  return {
    ok: true,
    registration: {
      platform: 'ios',
      token,
      bundleId: b.bundleId,
      environment: b.environment,
      appVersion: b.appVersion,
      optedIn: b.optedIn === true,
    },
  };
}

function sanitizeCallerTitle(raw?: string): string {
  const trimmed = raw?.trim() ?? '';
  return SAFE_CALLER_TITLE.test(trimmed) ? trimmed : 'Ferni';
}

function blockReason(opts: VoipRingOptions, hadCrisis: boolean): VoipBlockReason | null {
  if (hadCrisis) return 'crisis_cooldown';
  if (opts.focusActive) return 'focus_active';
  if (opts.inQuietHours) return 'quiet_hours';
  return null;
}

/** Register or update an iOS PushKit VoIP token in isolated `push_voip_tokens`. */
export async function registerVoipToken(
  userId: string,
  registration: VoipTokenRegistration,
  db: Firestore | null = getFirestoreDb(),
  env: Env = process.env
): Promise<boolean> {
  if (!isVoipCallkitRingOn(env) || !db) return false;
  const col = db.collection(VOIP_TOKENS_COLLECTION);
  const id = tokenDocId(registration.token);
  const record: VoipTokenRecord = {
    ...registration,
    userId,
    updatedAt: new Date().toISOString(),
  };
  await col.doc(id).set(cleanForFirestore(record));

  const snap = await col.where('userId', '==', userId).get();
  if (snap.docs.length > MAX_VOIP_DEVICES_PER_USER) {
    const oldestFirst = [...snap.docs].sort((a, b) =>
      String((a.data() as VoipTokenRecord).updatedAt ?? '').localeCompare(
        String((b.data() as VoipTokenRecord).updatedAt ?? '')
      )
    );
    const excess = oldestFirst.slice(0, oldestFirst.length - MAX_VOIP_DEVICES_PER_USER);
    await Promise.all(excess.map((doc) => doc.ref.delete()));
  }
  return true;
}

/** Remove one VoIP token owned by `userId`. Works even if the flag is later turned off. */
export async function unregisterVoipToken(
  userId: string,
  token: string,
  db: Firestore | null = getFirestoreDb()
): Promise<boolean> {
  if (!db) return false;
  const normalized = token.trim().toLowerCase();
  if (!TOKEN_PATTERN.test(normalized)) return false;
  const ref = db.collection(VOIP_TOKENS_COLLECTION).doc(tokenDocId(normalized));
  const doc = await ref.get();
  if (!doc.exists || (doc.data() as VoipTokenRecord | undefined)?.userId !== userId) {
    return false;
  }
  await ref.delete();
  return true;
}

/** Erase every VoIP token for `userId` on account deletion. */
export async function eraseVoipTokensFor(
  userId: string,
  db: Firestore | null = getFirestoreDb()
): Promise<void> {
  if (!db) return;
  const snap = await db.collection(VOIP_TOKENS_COLLECTION).where('userId', '==', userId).get();
  await Promise.all(snap.docs.map((doc) => doc.ref.delete()));
}

async function defaultSignProviderJwt(config: ApnsConfig, nowSec: number): Promise<string> {
  const key = await importPKCS8(config.p8.replace(/\\n/g, '\n'), 'ES256');
  return new SignJWT({})
    .setProtectedHeader({ alg: 'ES256', kid: config.keyId })
    .setIssuer(config.teamId)
    .setIssuedAt(nowSec)
    .sign(key);
}

let sharedTransport: ApnsTransport | null = null;
function getTransport(): ApnsTransport {
  sharedTransport ??= http2Transport();
  return sharedTransport;
}

/**
 * Send an opt-in APNs VoIP coaching ring (`apns-push-type: voip`) to all opted-in devices
 * for `userId`. Enforces flag, opt-in, crisis cooldown, Focus/DND, and quiet-hours gates.
 */
export async function sendVoipCoachingRing(
  userId: string,
  options: VoipRingOptions = {},
  deps: VoipRingDeps = {}
): Promise<VoipRingSendResult> {
  const env = deps.env ?? process.env;
  if (!isVoipCallkitRingOn(env)) return { sent: 0, reason: 'flag_off' };

  const db = deps.db ?? getFirestoreDb();
  if (!db) return { sent: 0, reason: 'not_configured' };

  const snap = await db.collection(VOIP_TOKENS_COLLECTION).where('userId', '==', userId).get();
  const records = snap.docs
    .map((doc) => ({ doc, data: doc.data() as VoipTokenRecord }))
    .filter((entry) => entry.data.optedIn === true);
  if (records.length === 0) {
    const anyRecords = snap.docs.length > 0;
    return { sent: 0, reason: anyRecords ? 'not_opted_in' : 'no_devices' };
  }

  const recentCrisis = deps.checkRecentCrisis
    ? await deps.checkRecentCrisis(userId)
    : (await hadRecentCrisis(userId, 7)).hasCrisis;
  const blocked = blockReason(options, recentCrisis);
  if (blocked) return { sent: 0, reason: blocked };

  const config = deps.config !== undefined ? deps.config : apnsConfig(env);
  if (!config) return { sent: 0, reason: 'not_configured' };

  const nowMs = deps.now ? deps.now() : Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  const jwt = await (deps.signProviderJwt ?? defaultSignProviderJwt)(config, nowSec);
  const transport = deps.transport ?? getTransport();

  const payload = JSON.stringify({
    callerName: sanitizeCallerTitle(options.callerName),
    personaId: options.personaId?.trim() || 'ferni',
    ringId: randomUUID(),
    kind: 'coaching_ring',
  });

  let sent = 0;
  for (const { doc, data } of records) {
    try {
      const res = await transport({
        origin: APNS_ORIGINS[data.environment],
        path: `/3/device/${data.token}`,
        headers: {
          authorization: `bearer ${jwt}`,
          'apns-topic': `${config.topic}.voip`,
          'apns-push-type': 'voip',
          'apns-priority': '10',
          'apns-expiration': String(nowSec + VOIP_EXPIRATION_SECONDS),
          'content-type': 'application/json',
        },
        body: payload,
      });
      if (res.status === 200) {
        sent += 1;
        continue;
      }
      let reason: string | undefined;
      try {
        reason = (JSON.parse(res.body) as { reason?: string }).reason;
      } catch {
        reason = undefined;
      }
      if (res.status === 410 || (reason && DEAD_REASONS.has(reason))) {
        await doc.ref.delete();
        log.info({ userId, status: res.status, reason }, 'Removed dead VoIP token');
      } else {
        log.warn({ userId, status: res.status, reason }, 'APNs VoIP ring rejected');
      }
    } catch (err) {
      log.warn({ userId, error: String(err) }, 'APNs VoIP ring request failed');
    }
  }

  return sent > 0 ? { sent, reason: 'sent' } : { sent: 0, reason: 'delivery_failed' };
}
