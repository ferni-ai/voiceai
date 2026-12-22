import { describe, expect, it, vi } from 'vitest';
import type { Firestore } from '@google-cloud/firestore';
import {
  eraseVoipTokensFor,
  parseVoipTokenRegistration,
  registerVoipToken,
  sendVoipCoachingRing,
  unregisterVoipToken,
} from '../voip-ring-push.js';
import type { ApnsConfig, ApnsTransport } from '../apns-sender.js';

function makeMemoryDb(): Firestore {
  const store = new Map<string, Map<string, Record<string, unknown>>>();
  const getCol = (name: string) => {
    let col = store.get(name);
    if (!col) {
      col = new Map();
      store.set(name, col);
    }
    return col;
  };
  return {
    collection: (name: string) => {
      const col = getCol(name);
      return {
        doc: (id: string) => ({
          set: async (data: Record<string, unknown>) => {
            col.set(id, { ...data });
          },
          get: async () => ({
            exists: col.has(id),
            data: () => col.get(id),
          }),
          delete: async () => {
            col.delete(id);
          },
        }),
        where: (field: string, _op: string, value: unknown) => ({
          get: async () => {
            const docs = [...col.entries()]
              .filter(([, data]) => data[field] === value)
              .map(([id, data]) => ({
                id,
                data: () => data,
                ref: {
                  delete: async () => {
                    col.delete(id);
                  },
                },
              }));
            return { docs };
          },
        }),
      };
    },
  } as unknown as Firestore;
}

const VALID_TOKEN = 'a'.repeat(64);
const DAYTIME_MS = Date.UTC(2026, 11, 19, 20, 0, 0); // 12:00 PST / 15:00 EST
const NIGHT_3AM_PST_MS = Date.UTC(2026, 11, 19, 11, 0, 0); // 03:00 America/Los_Angeles
const TEST_CONFIG: ApnsConfig = {
  p8: 'unused-in-mock',
  keyId: 'KEY123',
  teamId: 'TEAM123',
  topic: 'com.sethdford.ferni',
};

describe('voip-ring-push (Wave F2C-1)', () => {
  it('stays completely inert when IOS_VOIP_CALLKIT_RING is off by default', async () => {
    const db = makeMemoryDb();
    const saved = await registerVoipToken(
      'uid-1',
      {
        platform: 'ios',
        token: VALID_TOKEN,
        bundleId: 'com.sethdford.ferni',
        environment: 'production',
        appVersion: '1.0.0',
        optedIn: true,
        focusActive: false,
      },
      db,
      {}
    );
    expect(saved).toBe(false);

    const transport = vi.fn<ApnsTransport>();
    const res = await sendVoipCoachingRing(
      'uid-1',
      {},
      { db, env: {}, config: TEST_CONFIG, transport, now: () => DAYTIME_MS }
    );
    expect(res).toEqual({ sent: 0, reason: 'flag_off' });
    expect(transport).not.toHaveBeenCalled();
  });

  it('validates registration payload and sanitizes unsafe caller titles to Ferni', async () => {
    expect(parseVoipTokenRegistration({ platform: 'android', token: VALID_TOKEN }).ok).toBe(false);
    expect(parseVoipTokenRegistration({ platform: 'ios', token: 'short' }).ok).toBe(false);

    const ok = parseVoipTokenRegistration({
      platform: 'ios',
      token: VALID_TOKEN.toUpperCase(),
      bundleId: 'com.sethdford.ferni',
      environment: 'sandbox',
      appVersion: '1.0.0',
      optedIn: true,
      focusActive: false,
    });
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.registration.token).toBe(VALID_TOKEN);
      expect(ok.registration.optedIn).toBe(true);
      expect(ok.registration.focusActive).toBe(false);
    }

    const db = makeMemoryDb();
    const env = { IOS_VOIP_CALLKIT_RING: 'on' };
    await registerVoipToken(
      'uid-title',
      {
        platform: 'ios',
        token: VALID_TOKEN,
        bundleId: 'com.sethdford.ferni',
        environment: 'production',
        appVersion: '1.0.0',
        optedIn: true,
        focusActive: false,
      },
      db,
      env
    );
    let sentBody = '';
    const res = await sendVoipCoachingRing(
      'uid-title',
      { callerName: 'Board prep: negotiate $250k salary\nwith CEO' },
      {
        db,
        env,
        config: TEST_CONFIG,
        transport: async (req) => {
          sentBody = req.body;
          return { status: 200, body: '' };
        },
        checkRecentCrisis: async () => false,
        signProviderJwt: async () => 'mock-jwt',
        now: () => DAYTIME_MS,
      }
    );
    expect(res).toEqual({ sent: 1, reason: 'sent' });
    expect((JSON.parse(sentBody) as { callerName: string }).callerName).toBe('Ferni');
  });

  it('blocks rings on not_opted_in, server-computed 03:00 quiet hours, unknown/active Focus, and crisis_cooldown', async () => {
    const db = makeMemoryDb();
    const env = { IOS_VOIP_CALLKIT_RING: 'on' };
    const transport = vi.fn<ApnsTransport>();

    await registerVoipToken(
      'uid-optout',
      {
        platform: 'ios',
        token: VALID_TOKEN,
        bundleId: 'com.sethdford.ferni',
        environment: 'production',
        appVersion: '1.0.0',
        optedIn: false,
      },
      db,
      env
    );
    expect(
      await sendVoipCoachingRing(
        'uid-optout',
        {},
        { db, env, config: TEST_CONFIG, transport, now: () => DAYTIME_MS }
      )
    ).toEqual({ sent: 0, reason: 'not_opted_in' });

    await db
      .collection('bogle_users')
      .doc('uid-gates')
      .set({
        outreachPreferences: { timezone: 'America/Los_Angeles' },
      });
    await registerVoipToken(
      'uid-gates',
      {
        platform: 'ios',
        token: 'c'.repeat(64),
        bundleId: 'com.sethdford.ferni',
        environment: 'production',
        appVersion: '1.0.0',
        optedIn: true,
      },
      db,
      env
    );
    // 03:00 local time with NO body flags is blocked server-side by user timezone quiet hours.
    expect(
      await sendVoipCoachingRing(
        'uid-gates',
        {},
        {
          db,
          env,
          config: TEST_CONFIG,
          transport,
          checkRecentCrisis: async () => false,
          now: () => NIGHT_3AM_PST_MS,
        }
      )
    ).toEqual({ sent: 0, reason: 'quiet_hours' });
    // Daytime trigger with unknown Focus (omitted on device and trigger) fails closed.
    expect(
      await sendVoipCoachingRing(
        'uid-gates',
        {},
        {
          db,
          env,
          config: TEST_CONFIG,
          transport,
          checkRecentCrisis: async () => false,
          now: () => DAYTIME_MS,
        }
      )
    ).toEqual({ sent: 0, reason: 'focus_unknown' });
    expect(
      await sendVoipCoachingRing(
        'uid-gates',
        { focusActive: true },
        {
          db,
          env,
          config: TEST_CONFIG,
          transport,
          checkRecentCrisis: async () => false,
          now: () => DAYTIME_MS,
        }
      )
    ).toEqual({ sent: 0, reason: 'focus_active' });
    expect(
      await sendVoipCoachingRing(
        'uid-gates',
        { inQuietHours: true, focusActive: false },
        {
          db,
          env,
          config: TEST_CONFIG,
          transport,
          checkRecentCrisis: async () => false,
          now: () => DAYTIME_MS,
        }
      )
    ).toEqual({ sent: 0, reason: 'quiet_hours' });
    expect(
      await sendVoipCoachingRing(
        'uid-gates',
        { focusActive: false },
        {
          db,
          env,
          config: TEST_CONFIG,
          transport,
          checkRecentCrisis: async () => true,
          now: () => DAYTIME_MS,
        }
      )
    ).toEqual({ sent: 0, reason: 'crisis_cooldown' });
    // Device-reported Focus ON always overrides a trigger passing focusActive: false.
    await registerVoipToken(
      'uid-device-focus',
      {
        platform: 'ios',
        token: 'd'.repeat(64),
        bundleId: 'com.sethdford.ferni',
        environment: 'production',
        appVersion: '1.0.0',
        optedIn: true,
        focusActive: true,
      },
      db,
      env
    );
    expect(
      await sendVoipCoachingRing(
        'uid-device-focus',
        { focusActive: false },
        {
          db,
          env,
          config: TEST_CONFIG,
          transport,
          checkRecentCrisis: async () => false,
          now: () => DAYTIME_MS,
        }
      )
    ).toEqual({ sent: 0, reason: 'focus_active' });
    expect(transport).not.toHaveBeenCalled();
  });

  it('sends real APNs VoIP headers with 30s expiry and forgets dead 410 tokens', async () => {
    const db = makeMemoryDb();
    const env = { IOS_VOIP_CALLKIT_RING: 'on' };
    const deadToken = 'b'.repeat(64);
    await registerVoipToken(
      'uid-1',
      {
        platform: 'ios',
        token: VALID_TOKEN,
        bundleId: 'com.sethdford.ferni',
        environment: 'production',
        appVersion: '1.0.0',
        optedIn: true,
        focusActive: false,
      },
      db,
      env
    );
    await registerVoipToken(
      'uid-1',
      {
        platform: 'ios',
        token: deadToken,
        bundleId: 'com.sethdford.ferni',
        environment: 'sandbox',
        appVersion: '1.0.0',
        optedIn: true,
        focusActive: false,
      },
      db,
      env
    );

    const calls: Parameters<ApnsTransport>[0][] = [];
    const transport: ApnsTransport = async (req) => {
      calls.push(req);
      if (req.path.endsWith(deadToken)) {
        return { status: 410, body: JSON.stringify({ reason: 'Unregistered' }) };
      }
      return { status: 200, body: '' };
    };

    const res = await sendVoipCoachingRing(
      'uid-1',
      { callerName: 'Maya', personaId: 'maya-santos' },
      {
        db,
        env,
        config: TEST_CONFIG,
        transport,
        checkRecentCrisis: async () => false,
        signProviderJwt: async () => 'mock-jwt',
        now: () => DAYTIME_MS,
      }
    );
    expect(res).toEqual({ sent: 1, reason: 'sent' });
    expect(calls).toHaveLength(2);
    expect(calls[0]?.headers['apns-push-type']).toBe('voip');
    expect(calls[0]?.headers['apns-topic']).toBe('com.sethdford.ferni.voip');
    expect(calls[0]?.headers['apns-priority']).toBe('10');
    expect(calls[0]?.headers['apns-expiration']).toBe(String(Math.floor(DAYTIME_MS / 1000) + 30));

    const payload = JSON.parse(calls[0]!.body) as Record<string, unknown>;
    expect(payload.callerName).toBe('Maya');
    expect(payload.personaId).toBe('maya-santos');
    expect(payload.kind).toBe('coaching_ring');

    // Dead token was automatically purged; live token remains until erased.
    expect(await unregisterVoipToken('uid-1', deadToken, db)).toBe(false);
    await eraseVoipTokensFor('uid-1', db);
    expect(await unregisterVoipToken('uid-1', VALID_TOKEN, db)).toBe(false);
  });

  it('skips APNs delivery completely when user had a recent crisis', async () => {
    const db = makeMemoryDb();
    const env = { IOS_VOIP_CALLKIT_RING: 'on' };
    await registerVoipToken(
      'uid-crisis',
      {
        platform: 'ios',
        token: VALID_TOKEN,
        bundleId: 'com.sethdford.ferni',
        environment: 'production',
        appVersion: '1.0.0',
        optedIn: true,
      },
      db,
      env
    );
    const transport = vi.fn<ApnsTransport>();
    const res = await sendVoipCoachingRing(
      'uid-crisis',
      {},
      {
        db,
        env,
        config: TEST_CONFIG,
        transport,
        checkRecentCrisis: async () => true,
        signProviderJwt: async () => 'mock-jwt',
      }
    );
    expect(res).toEqual({ sent: 0, reason: 'crisis_cooldown' });
    expect(transport).not.toHaveBeenCalled();
  });
});
