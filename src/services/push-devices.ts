/**
 * Native push devices: iOS APNs alert tokens, Android FCM tokens, and iOS
 * ActivityKit Live Activity push-to-start tokens.
 *
 * Each token kind lives in its own server-only Firestore collection so FCM and
 * Live Activity push-to-start tokens never receive alert pushes, never count
 * toward or evict alert devices under MAX_DEVICES_PER_USER, and never pollute
 * `hasPushDevice`. Account deletion (`eraseDevicesFor`) wipes all three
 * collections in parallel.
 *
 * New token kinds are gated off by default behind `ANDROID_FCM_PUSH` and
 * `IOS_LIVE_ACTIVITY_PUSH`.
 *
 * Never log a token: anyone holding one can push to that device.
 *
 * @module services/push-devices
 */
import { createHash } from 'node:crypto';
import type { Firestore } from '@google-cloud/firestore';
import { flagOn, type Env } from '../config/env-flag.js';
import { getFirestoreDb } from '../utils/firestore-utils.js';
import { cleanForFirestore } from '../utils/safe-firestore.js';

export const PUSH_DEVICES_COLLECTION = 'push_devices';
const PUSH_FCM_DEVICES_COLLECTION = 'push_fcm_devices';
const PUSH_LIVE_ACTIVITY_TOKENS_COLLECTION = 'push_live_activity_tokens';

/** Devices one person may have registered per collection; the oldest go first. */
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

function collectionFor(device: Pick<PushDevice, 'platform' | 'tokenKind'>): string {
  if (device.platform === 'android') return PUSH_FCM_DEVICES_COLLECTION;
  if (device.tokenKind === 'live_activity_start') return PUSH_LIVE_ACTIVITY_TOKENS_COLLECTION;
  return PUSH_DEVICES_COLLECTION;
}

/** The body of POST /api/push/devices, or the reason it isn't one. */
export function parseDeviceRegistration(
  body: unknown,
  env: Env = process.env
): { ok: true; device: DeviceRegistration } | { ok: false; error: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  const allowAndroid = flagOn('ANDROID_FCM_PUSH', env);
  const allowLiveActivity = flagOn('IOS_LIVE_ACTIVITY_PUSH', env);

  if (b.platform !== 'ios' && !(allowAndroid && b.platform === 'android')) {
    return {
      ok: false,
      error: allowAndroid ? "platform must be 'ios' or 'android'" : "platform must be 'ios'",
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
      !(allowLiveActivity && rawKind === 'live_activity_start')
    ) {
      return {
        ok: false,
        error: allowLiveActivity
          ? "tokenKind for iOS must be 'apns' or 'live_activity_start'"
          : "tokenKind for iOS must be 'apns'",
      };
    }
    return {
      ok: true,
      device: {
        platform: 'ios',
        token,
        ...(rawKind ? { tokenKind: rawKind } : {}),
        bundleId: b.bundleId,
        environment: b.environment,
        appVersion: b.appVersion,
      },
    };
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

/** The user's device documents in one collection, newest registration first. */
async function deviceDocs(
  userId: string,
  db: Firestore,
  collection: string
): Promise<Array<{ id: string; device: PushDevice }>> {
  const snap = await db.collection(collection).where('userId', '==', userId).get();
  return snap.docs
    .map((doc) => ({ id: doc.id, device: doc.data() as PushDevice }))
    .sort((a, b) => b.device.updatedAt.localeCompare(a.device.updatedAt));
}

/** The user's iOS APNs alert devices, newest registration first. */
export async function listDevices(userId: string, db?: Firestore): Promise<PushDevice[]> {
  return (await deviceDocs(userId, database(db), PUSH_DEVICES_COLLECTION)).map((d) => d.device);
}

/** The user's Android FCM devices, newest registration first. */
export async function listFcmDevices(userId: string, db?: Firestore): Promise<PushDevice[]> {
  return (await deviceDocs(userId, database(db), PUSH_FCM_DEVICES_COLLECTION)).map((d) => d.device);
}

/** The user's iOS ActivityKit Live Activity push-to-start tokens, newest first. */
export async function listLiveActivityTokens(
  userId: string,
  db?: Firestore
): Promise<PushDevice[]> {
  return (await deviceDocs(userId, database(db), PUSH_LIVE_ACTIVITY_TOKENS_COLLECTION)).map(
    (d) => d.device
  );
}

async function deleteDocs(db: Firestore, collection: string, ids: string[]): Promise<void> {
  await Promise.all(ids.map(async (id) => db.collection(collection).doc(id).delete()));
}

/**
 * Save the device for `userId` in its kind-specific collection (taking the token
 * from whoever had it), then drop their oldest devices beyond MAX_DEVICES_PER_USER
 * in that collection only.
 */
export async function registerDevice(
  userId: string,
  device: DeviceRegistration,
  opts: { db?: Firestore; now?: Date } = {}
): Promise<void> {
  const db = database(opts.db);
  const collection = collectionFor(device);
  const record: PushDevice = {
    ...device,
    userId,
    updatedAt: (opts.now ?? new Date()).toISOString(),
  };
  await db.collection(collection).doc(deviceDocId(device.token)).set(cleanForFirestore(record));

  const extra = (await deviceDocs(userId, db, collection)).slice(MAX_DEVICES_PER_USER);
  await deleteDocs(
    db,
    collection,
    extra.map((d) => d.id)
  );
}

async function unregisterFromCollection(
  db: Firestore,
  collection: string,
  userId: string,
  token: string
): Promise<boolean> {
  const ref = db.collection(collection).doc(deviceDocId(token));
  const snap = await ref.get();
  if (!snap.exists || (snap.data() as PushDevice | undefined)?.userId !== userId) return false;
  await ref.delete();
  return true;
}

/** Forget the token, only if it is still `userId`'s. True when something was removed. */
export async function unregisterDevice(
  userId: string,
  token: string,
  db?: Firestore
): Promise<boolean> {
  const resolved = database(db);
  if (APNS_HEX_ANY_CASE.test(token)) {
    const [apnsRemoved, laRemoved] = await Promise.all([
      unregisterFromCollection(resolved, PUSH_DEVICES_COLLECTION, userId, token),
      unregisterFromCollection(resolved, PUSH_LIVE_ACTIVITY_TOKENS_COLLECTION, userId, token),
    ]);
    return apnsRemoved || laRemoved;
  }
  return unregisterFromCollection(resolved, PUSH_FCM_DEVICES_COLLECTION, userId, token);
}

/** Account deletion: every device and push-to-start token the user registered. Throws on failure. */
export async function eraseDevicesFor(userId: string, db?: Firestore): Promise<void> {
  const resolved = database(db);
  const collections = [
    PUSH_DEVICES_COLLECTION,
    PUSH_FCM_DEVICES_COLLECTION,
    PUSH_LIVE_ACTIVITY_TOKENS_COLLECTION,
  ];
  await Promise.all(
    collections.map(async (collection) => {
      const docs = await deviceDocs(userId, resolved, collection);
      await deleteDocs(
        resolved,
        collection,
        docs.map((d) => d.id)
      );
    })
  );
}
