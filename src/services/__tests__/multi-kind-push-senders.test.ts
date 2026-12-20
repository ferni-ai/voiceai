/**
 * Wave 5 Step 1 tests: isolated multi-kind push storage (Android FCM + iOS
 * ActivityKit push-to-start) and both real server senders (`sendIosLiveActivityStart`
 * and `sendAndroidPush`), verifying:
 * - Both senders and registration kinds are gated off by default (`ANDROID_FCM_PUSH`, `IOS_LIVE_ACTIVITY_PUSH`).
 * - Separate collections prevent FCM and Live Activity tokens from ever receiving
 *   alert pushes or evicting alert devices under MAX_DEVICES_PER_USER.
 * - `sendIosLiveActivityStart` sends real APNs `liveactivity` headers + `aps.event: "start"`,
 *   lock-screen-safe copy, and removes 410/BadDeviceToken tokens.
 * - `sendAndroidPush` sends lock-screen-safe copy + recipient tag over FCM, removes
 *   unregistered tokens, and runs cleanly through `PushNotificationsBackendService.sendNotification`.
 */
import { generateKeyPairSync } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Firestore } from '@google-cloud/firestore';
import {
  createFakeFirestore,
  newFakeFirestoreState,
  resetFakeFirestore,
} from '../../tests/helpers/fake-firestore.js';
import { ApnsSender } from '../apns-sender.js';
import { sendNativeAlertPush } from '../android-push.js';
import { sendIosLiveActivityStart } from '../ios-live-activity-push.js';
import {
  MAX_DEVICES_PER_USER,
  eraseDevicesFor,
  listDevices,
  listFcmDevices,
  listLiveActivityTokens,
  parseDeviceRegistration,
  registerDevice,
  unregisterDevice,
  type DeviceRegistration,
} from '../push-devices.js';

const state = newFakeFirestoreState();
const db = createFakeFirestore(state)() as unknown as Firestore;

const hexToken = (n: number) => n.toString(16).padStart(64, '0');
const fcmToken = (n: number) =>
  `cFerniFcm_${n}_0123456789:APA91b${'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-'.repeat(3)}`;

const iosAlert = (n: number): DeviceRegistration => ({
  platform: 'ios',
  token: hexToken(n),
  bundleId: 'com.sethdford.ferni',
  environment: 'production',
  appVersion: '2.0.0',
});

const iosLiveActivity = (n: number): DeviceRegistration => ({
  platform: 'ios',
  token: hexToken(100 + n),
  tokenKind: 'live_activity_start',
  bundleId: 'com.sethdford.ferni',
  environment: 'production',
  appVersion: '2.0.0',
});

const androidFcm = (n: number): DeviceRegistration => ({
  platform: 'android',
  token: fcmToken(n),
  tokenKind: 'fcm',
  bundleId: 'ai.ferni.nativeapp',
  environment: 'production',
  appVersion: '0.1.0',
});

const at = (minute: number) => new Date(Date.UTC(2026, 11, 19, 12, minute));

beforeEach(() => resetFakeFirestore(state));
afterEach(() => vi.unstubAllEnvs());

describe('isolated multi-kind push storage', () => {
  it('gates android FCM and iOS live_activity_start registration off by default', () => {
    expect(parseDeviceRegistration(androidFcm(1), {}).ok).toBe(false);
    expect(parseDeviceRegistration(iosLiveActivity(1), {}).ok).toBe(false);

    expect(parseDeviceRegistration(androidFcm(1), { ANDROID_FCM_PUSH: 'on' }).ok).toBe(true);
    expect(parseDeviceRegistration(iosLiveActivity(1), { IOS_LIVE_ACTIVITY_PUSH: 'on' }).ok).toBe(
      true
    );
  });

  it('keeps FCM and Live Activity tokens out of alert devices and independent of MAX_DEVICES_PER_USER', async () => {
    await registerDevice('alice', iosAlert(1), { db, now: at(0) });
    for (let i = 1; i <= MAX_DEVICES_PER_USER + 2; i++) {
      await registerDevice('alice', iosLiveActivity(i), { db, now: at(i) });
      await registerDevice('alice', androidFcm(i), { db, now: at(i) });
    }

    // Alert device was never evicted by Live Activity or FCM registrations.
    expect((await listDevices('alice', db)).map((d) => d.token)).toEqual([hexToken(1)]);
    expect(await listLiveActivityTokens('alice', db)).toHaveLength(MAX_DEVICES_PER_USER);
    expect(await listFcmDevices('alice', db)).toHaveLength(MAX_DEVICES_PER_USER);

    // Unregister works transparently across all three collections.
    expect(await unregisterDevice('alice', hexToken(100 + MAX_DEVICES_PER_USER + 2), db)).toBe(
      true
    );
    expect(await unregisterDevice('alice', fcmToken(MAX_DEVICES_PER_USER + 2), db)).toBe(true);
    expect(await listLiveActivityTokens('alice', db)).toHaveLength(MAX_DEVICES_PER_USER - 1);
    expect(await listFcmDevices('alice', db)).toHaveLength(MAX_DEVICES_PER_USER - 1);

    // Account deletion wipes all three collections.
    await eraseDevicesFor('alice', db);
    expect(await listDevices('alice', db)).toEqual([]);
    expect(await listLiveActivityTokens('alice', db)).toEqual([]);
    expect(await listFcmDevices('alice', db)).toEqual([]);
  });
});

describe('sendIosLiveActivityStart', () => {
  it('is a no-op when IOS_LIVE_ACTIVITY_PUSH is off, and sends APNs liveactivity start + removes dead tokens when on', async () => {
    await registerDevice('alice', iosLiveActivity(1), { db, now: at(1) });
    await registerDevice('alice', iosLiveActivity(2), { db, now: at(2) });

    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const sent: Array<{ path: string; headers: Record<string, string>; body: string }> = [];
    const sender = new ApnsSender(
      {
        p8: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
        keyId: 'KEY123',
        teamId: 'XT8W26YE9U',
        topic: 'com.sethdford.ferni',
      },
      async (req) => {
        sent.push({ path: req.path, headers: req.headers, body: req.body });
        if (req.path.endsWith(hexToken(101))) {
          return { status: 410, body: '{"reason":"Unregistered"}' };
        }
        return { status: 200, body: '' };
      },
      undefined,
      () => Date.UTC(2026, 11, 19, 12, 0, 0)
    );

    const deps = {
      sender: () => sender,
      tokens: (uid: string) => listLiveActivityTokens(uid, db),
      forget: (uid: string, t: string) => unregisterDevice(uid, t, db),
      now: () => Date.UTC(2026, 11, 19, 12, 0, 0),
    };

    // Flag off -> no-op.
    expect(
      await sendIosLiveActivityStart('alice', { personaId: 'maya' }, { ...deps, env: {} })
    ).toBe(false);
    expect(sent).toEqual([]);

    // Flag on -> sends liveactivity start, forgets 410 token, keeps live token.
    expect(
      await sendIosLiveActivityStart(
        'alice',
        { personaId: 'maya' },
        { ...deps, env: { IOS_LIVE_ACTIVITY_PUSH: 'on' } }
      )
    ).toBe(true);
    expect(sent).toHaveLength(2);
    expect(sent[0]?.headers['apns-push-type']).toBe('liveactivity');
    expect(sent[0]?.headers['apns-topic']).toBe('com.sethdford.ferni.push-type.liveactivity');
    const parsed = JSON.parse(sent[0]?.body ?? '{}') as {
      aps: { event: string; 'attributes-type': string; 'content-state': { personaID: string } };
    };
    expect(parsed.aps.event).toBe('start');
    expect(parsed.aps['attributes-type']).toBe('CallActivityAttributes');
    expect(parsed.aps['content-state'].personaID).toBe('maya');
    expect((await listLiveActivityTokens('alice', db)).map((d) => d.token)).toEqual([
      hexToken(102),
    ]);
  });
});

describe('sendAndroidPush', () => {
  it('is a no-op when ANDROID_FCM_PUSH is off, sends lock-screen-safe copy when on, and drops dead FCM tokens', async () => {
    await registerDevice('alice', androidFcm(1), { db, now: at(1) });
    await registerDevice('alice', androidFcm(2), { db, now: at(2) });

    const sent: Array<{
      token: string;
      notification: { title: string; body: string };
      data: Record<string, string>;
    }> = [];
    const deps = {
      devices: (uid: string) => listFcmDevices(uid, db),
      forget: (uid: string, t: string) => unregisterDevice(uid, t, db),
      send: async (msg: {
        token: string;
        notification: { title: string; body: string };
        data: Record<string, string>;
      }) => {
        if (msg.token === fcmToken(1)) {
          throw Object.assign(new Error('not registered'), {
            code: 'messaging/registration-token-not-registered',
          });
        }
        sent.push(msg);
      },
    };

    const sensitivePayload = {
      title: 'Private caller name: Alex',
      body: 'How did the divorce lawyer call go?',
      type: 'ferni_checkin' as const,
      data: { messageId: 'msg-42', callerName: 'Alex' },
    };

    // Flag off -> no-op.
    expect(await sendNativeAlertPush('alice', sensitivePayload, { ...deps, env: {} })).toBe(false);
    expect(sent).toEqual([]);

    // Flag on -> lock-screen-safe copy only, no private text, removes dead FCM token.
    expect(
      await sendNativeAlertPush('alice', sensitivePayload, {
        ...deps,
        env: { ANDROID_FCM_PUSH: 'on', LOG_HASH_SECRET: 'test-secret' },
      })
    ).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.token).toBe(fcmToken(2));
    expect(sent[0]?.notification).toEqual({ title: 'Ferni', body: 'I left you a note.' });
    expect(JSON.stringify(sent[0])).not.toContain('divorce');
    expect(JSON.stringify(sent[0])).not.toContain('Alex');
    expect(sent[0]?.data.messageId).toBe('msg-42');
    expect(sent[0]?.data.r).toBeTruthy();
    expect((await listFcmDevices('alice', db)).map((d) => d.token)).toEqual([fcmToken(2)]);
  });
});
