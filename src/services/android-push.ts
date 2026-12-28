/**
 * Android FCM push sender (`ANDROID_FCM_PUSH`, off by default).
 *
 * Mirrors `ios-push.ts` lock-screen privacy guarantees:
 * - Reads only `push_fcm_devices` (isolated from iOS APNs alert tokens).
 * - Sends only lock-screen-safe copy (`lockScreenCopy`) and safe IDs (`idsOnly`
 *   plus opaque `recipientTag`), never caller names or private text.
 * - Forgets tokens FCM reports as unregistered/invalid.
 * - Never throws so web and iOS delivery channels continue cleanly.
 *
 * @module services/android-push
 */
import { flagOn, type Env } from '../config/env-flag.js';
import { getAdminMessaging } from '../utils/firebase-admin-app.js';
import { createLogger } from '../utils/safe-logger.js';
import { lockScreenCopy, recipientTag, sendIosPush } from './ios-push.js';
import { listFcmDevices, unregisterDevice, type PushDevice } from './push-devices.js';
import type { PushNotificationPayload } from './push-notifications.js';

const log = createLogger({ module: 'android-push' });

const DEAD_FCM_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
]);

interface FcmMessage {
  token: string;
  notification: { title: string; body: string };
  data: Record<string, string>;
}

interface AndroidPushDeps {
  env?: Env;
  devices: (userId: string) => Promise<PushDevice[]>;
  forget: (userId: string, token: string) => Promise<unknown>;
  send: (message: FcmMessage) => Promise<unknown>;
}

const defaultDeps: AndroidPushDeps = {
  devices: listFcmDevices,
  forget: unregisterDevice,
  send: async (message) => getAdminMessaging().send(message),
};

function idsOnly(data: Record<string, unknown> = {}): Record<string, string> {
  return Object.fromEntries(
    Object.entries(data).filter(
      (e): e is [string, string] =>
        typeof e[1] === 'string' && (e[0] === 'kind' || e[0] === 'action' || /Id$/.test(e[0]))
    )
  );
}

function errorCode(error: unknown): string | undefined {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : undefined;
}

/**
 * Send a lock-screen-safe push notification to the member's Android devices over FCM.
 * Returns true only when FCM accepted at least one message. Never throws.
 */
async function sendAndroidPush(
  userId: string,
  payload: PushNotificationPayload,
  deps: AndroidPushDeps = defaultDeps
): Promise<boolean> {
  try {
    const env = deps.env ?? process.env;
    if (!flagOn('ANDROID_FCM_PUSH', env)) return false;

    const devices = await deps.devices(userId);
    if (devices.length === 0) return false;

    const copy = lockScreenCopy(payload);
    const recipient = recipientTag(userId, env);
    const data: Record<string, string> = {
      ...idsOnly(payload.data),
      type: payload.type,
      ...(payload.personaId && { personaId: payload.personaId }),
      ...(recipient && { r: recipient }),
    };

    let delivered = 0;
    const dead: PushDevice[] = [];

    await Promise.all(
      devices.map(async (device) => {
        try {
          await deps.send({
            token: device.token,
            notification: { title: copy.title, body: copy.body },
            data,
          });
          delivered += 1;
        } catch (err) {
          const code = errorCode(err);
          if (code && DEAD_FCM_CODES.has(code)) {
            dead.push(device);
          } else {
            log.warn({ userId, code, error: String(err) }, 'Android FCM push failed for device');
          }
        }
      })
    );

    await Promise.all(dead.map(async (d) => deps.forget(userId, d.token)));
    log.info(
      { userId, type: payload.type, devices: devices.length, delivered, removed: dead.length },
      'Android FCM push'
    );
    return delivered > 0;
  } catch (error) {
    log.warn({ error: String(error), userId }, 'Android FCM push failed');
    return false;
  }
}

/** Deliver to the member's native mobile devices (iOS APNs + Android FCM). Never throws. */
export async function sendNativeAlertPush(
  userId: string,
  payload: PushNotificationPayload,
  androidDeps: AndroidPushDeps = defaultDeps
): Promise<boolean> {
  const [ios, android] = await Promise.all([
    sendIosPush(userId, payload),
    sendAndroidPush(userId, payload, androidDeps),
  ]);
  return ios || android;
}
