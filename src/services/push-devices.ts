/**
 * Native push devices: the iPhone app's APNs device tokens.
 *
 * One Firestore document per token, push_devices/<sha256(token)>, holding the
 * user it belongs to. A token belongs to whoever registered it last (the same
 * phone signed in to a new account), so a token can never reach two people.
 * The collection is server-only (firestore.rules denies clients by default).
 *
 * Browser subscriptions stay in push_subscriptions (push-notifications.ts);
 * they need web-push keys, which a device token doesn't have.
 *
 * Never log a token: anyone holding one, with the app's APNs key, can push to
 * that phone.
 *
 * @module services/push-devices
 */
import { createHash } from 'node:crypto';
import type { Firestore } from '@google-cloud/firestore';
import { flagOn, type Env } from '../config/env-flag.js';
import { getFirestoreDb } from '../utils/firestore-utils.js';

export const PUSH_DEVICES_COLLECTION = 'push_devices';
/** Phones and iPads one person may have registered; the oldest go first. */
export const MAX_DEVICES_PER_USER = 10;

export type ApnsEnvironment = 'sandbox' | 'production';
type PushPlatform = 'ios' | 'android';
type PushTokenKind = 'apns' | 'fcm' | 'live_activity_start';

export interface PushDevice {
  userId: string;
  platform: PushPlatform;
  token: string;
  /** Omitted on legacy iOS APNs registrations (treated as 'apns'). */
  tokenKind?: PushTokenKind;
  bundleId: string;
  environment: ApnsEnvironment;
  appVersion: string;
  /** ISO time of the last registration. */
  updatedAt: string;
}

export type DeviceRegistration = Omit<PushDevice, 'userId' | 'updatedAt'>;

// APNs tokens are 32 bytes today (64 hex digits); Apple says not to assume a fixed length.
const APNS_HEX_TOKEN = /^[0-9a-f]{64,200}$/;
const APNS_HEX_ANY_CASE = /^[0-9a-fA-F]{64,200}$/;
// FCM registration tokens are opaque case-sensitive strings (typically 140-180 chars of URL-safe + ':').
const FCM_TOKEN = /^[A-Za-z0-9:_-]{80,400}$/;
const BUNDLE_ID = /^[A-Za-z0-9][A-Za-z0-9.-]{0,154}$/;
const APP_VERSION = /^[0-9A-Za-z.+() -]{1,32}$/;

/** The body of POST /api/push/devices, or the reason it isn't one. */
export function parseDeviceRegistration(
  body: unknown,
  env: Env = process.env
): { ok: true; device: DeviceRegistration } | { ok: false; error: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  const multiKind = flagOn('PUSH_MULTI_TOKEN_KINDS', env);
  if (b.platform !== 'ios' && !(multiKind && b.platform === 'android')) {
    return {
      ok: false,
      error: multiKind ? "platform must be 'ios' or 'android'" : "platform must be 'ios'",
    };
  }
  if (typeof b.bundleId !== 'string' || !BUNDLE_ID.test(b.bundleId)) {
    return { ok: false, error: 'bundleId is required' };
  }
  if (b.environment !== 'sandbox' && b.environment !== 'production') {
    return { ok: false, error: "environment must be 'sandbox' or 'production'" };
  }
  if (typeof b.appVersion !== 'string' || !APP_VERSION.test(b.appVersion)) {
    return { ok: false, error: 'appVersion is required' };
  }

  if (b.platform === 'ios') {
    const token = typeof b.token === 'string' ? b.token.toLowerCase() : '';
    if (!APNS_HEX_TOKEN.test(token)) {
      return { ok: false, error: 'token must be the APNs device token in hex' };
    }
    const rawKind = b.tokenKind;
    if (
      rawKind !== undefined &&
      rawKind !== 'apns' &&
      !(multiKind && rawKind === 'live_activity_start')
    ) {
      return {
        ok: false,
        error: multiKind
          ? "tokenKind for iOS must be 'apns' or 'live_activity_start'"
          : "tokenKind for iOS must be 'apns'",
      };
    }
    const device: DeviceRegistration = {
      platform: 'ios',
      token,
      ...(rawKind ? { tokenKind: rawKind } : {}),
      bundleId: b.bundleId,
      environment: b.environment,
      appVersion: b.appVersion,
    };
    return { ok: true, device };
  }

  const fcmToken = typeof b.token === 'string' ? b.token : '';
  if (!FCM_TOKEN.test(fcmToken)) {
    return { ok: false, error: 'token must be a valid FCM registration token' };
  }
  if (b.tokenKind !== undefined && b.tokenKind !== 'fcm') {
    return { ok: false, error: "tokenKind for Android must be 'fcm'" };
  }
  return {
    ok: true,
    device: {
      platform: 'android',
      token: fcmToken,
      tokenKind: 'fcm',
      bundleId: b.bundleId,
      environment: b.environment,
      appVersion: b.appVersion,
    },
  };
}

/** Document id for a token: tokens aren't logged or used as ids. */
export function deviceDocId(token: string): string {
  const canonical = APNS_HEX_ANY_CASE.test(token) ? token.toLowerCase() : token;
  return createHash('sha256').update(canonical).digest('hex');
}

function database(db?: Firestore): Firestore {
  const resolved = db ?? getFirestoreDb();
  if (!resolved) throw new Error('Firestore unavailable');
  return resolved;
}

/** The user's device documents, newest registration first. */
async function deviceDocs(
  userId: string,
  db: Firestore
): Promise<Array<{ id: string; device: PushDevice }>> {
  const snap = await db.collection(PUSH_DEVICES_COLLECTION).where('userId', '==', userId).get();
  return snap.docs
    .map((doc) => ({ id: doc.id, device: doc.data() as PushDevice }))
    .sort((a, b) => b.device.updatedAt.localeCompare(a.device.updatedAt));
}

/** The user's devices, newest registration first. */
export async function listDevices(userId: string, db?: Firestore): Promise<PushDevice[]> {
  return (await deviceDocs(userId, database(db))).map((d) => d.device);
}

async function deleteDocs(db: Firestore, ids: string[]): Promise<void> {
  await Promise.all(ids.map(async (id) => db.collection(PUSH_DEVICES_COLLECTION).doc(id).delete()));
}

/**
 * Save the device for `userId` (taking the token from whoever had it), then
 * drop their oldest devices beyond MAX_DEVICES_PER_USER.
 */
export async function registerDevice(
  userId: string,
  device: DeviceRegistration,
  opts: { db?: Firestore; now?: Date } = {}
): Promise<void> {
  const db = database(opts.db);
  const record: PushDevice = {
    ...device,
    userId,
    updatedAt: (opts.now ?? new Date()).toISOString(),
  };
  await db.collection(PUSH_DEVICES_COLLECTION).doc(deviceDocId(device.token)).set(record);

  const extra = (await deviceDocs(userId, db)).slice(MAX_DEVICES_PER_USER);
  await deleteDocs(
    db,
    extra.map((d) => d.id)
  );
}

/** Forget the token, only if it is still `userId`'s. True when something was removed. */
export async function unregisterDevice(
  userId: string,
  token: string,
  db?: Firestore
): Promise<boolean> {
  const ref = database(db).collection(PUSH_DEVICES_COLLECTION).doc(deviceDocId(token));
  const snap = await ref.get();
  if (!snap.exists || (snap.data() as PushDevice | undefined)?.userId !== userId) return false;
  await ref.delete();
  return true;
}

/** Account deletion: every device the user registered. Throws when it can't. */
export async function eraseDevicesFor(userId: string, db?: Firestore): Promise<void> {
  const resolved = database(db);
  await deleteDocs(
    resolved,
    (await deviceDocs(userId, resolved)).map((d) => d.id)
  );
}
