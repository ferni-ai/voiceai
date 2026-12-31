/**
 * CRISIS_QUIET_HOLDS_OWNER_CALLS, the shared reader (owner-call-quiet.ts): a call to the owner's
 * own number waits out the quiet window readRecentCrisis reads, a call to a different verified number
 * does not, the exemptions are decided before any read, and a read that fails holds the call. The real
 * readRecentCrisis and userReach run over an in-memory Firestore; only Firebase Auth is stubbed.
 * All records are fictional.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pathFirestore } from '../proactive-channels/__tests__/path-firestore.js';

const docs = new Map<string, Record<string, unknown>>();
const store = vi.hoisted(() => ({ down: false, reads: 0, none: false }));
const db = () => {
  if (store.none) return null;
  const real = pathFirestore(docs) as { collection: (name: string) => unknown };
  return {
    collection: (name: string) => {
      store.reads++;
      if (store.down) throw new Error('firestore unavailable');
      return real.collection(name);
    },
  };
};
vi.mock('../../superhuman/firestore-utils.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getFirestoreDb: () => db(),
}));
vi.mock('../../../utils/firestore-utils.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getFirestoreDb: () => db(),
}));
const auth = vi.hoisted(() => ({ phone: undefined as string | undefined, fails: false }));
vi.mock('../../identity/firebase-auth.js', () => ({
  getFirebaseUser: vi.fn(async () => null),
  getFirebaseUserOrThrow: vi.fn(async () => {
    if (auth.fails) throw new Error('auth unavailable');
    return auth.phone ? { phoneNumber: auth.phone } : null;
  }),
}));
const logged = vi.hoisted(() => [] as Array<{ level: string; fields: unknown; msg: string }>);
vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../utils/safe-logger.js')>();
  const keep = (level: string) => (fields: unknown, msg: string) =>
    void logged.push({ level, fields, msg });
  return {
    ...real,
    createLogger: (ctx: { module?: string }) =>
      ctx.module === 'owner-call-quiet'
        ? { info: keep('info'), warn: keep('warn'), error: keep('error'), debug: keep('debug') }
        : real.createLogger(ctx as never),
  };
});

const { ownerCallQuiet } = await import('../owner-call-quiet.js');
const QUIET_CALL = 'Not calling: quiet';
const { gateCrisisSignals, QUIET_ONLY_SOURCE } =
  await import('../../human-transfer/crisis-signals.js');
const { asCrisisCallMe, asOwnCallMe } = await import('../held-call.js');

const UID = 'owner-uid-quiet';
const OWNER = '+15555550142';
const OTHER = '+15555550199';
const DAY = 24 * 3600_000;
const ON = () => vi.stubEnv('CRISIS_QUIET_HOLDS_OWNER_CALLS', 'on');

/** A crisis-level crisis_signals record `daysAgo` old (the 988 script's signals), no words. */
function crisisRecord(daysAgo: number, extra: Record<string, unknown> = {}, uid = UID): void {
  const at = new Date(Date.now() - daysAgo * DAY).toISOString();
  docs.set(`bogle_users/${uid}/crisis_signals/s${docs.size}`, {
    timestamp: at,
    signals: gateCrisisSignals('script'),
    ...extra,
  });
}
const toOwner = (toPhone = OWNER, more: object = {}) =>
  ownerCallQuiet({ userId: UID, toPhone, ...more });

beforeEach(() => {
  docs.clear();
  logged.length = 0;
  Object.assign(store, { down: false, reads: 0, none: false });
  Object.assign(auth, { phone: undefined, fails: false });
  docs.set(`bogle_users/${UID}`, { linkedIdentifiers: [`phone:${OWNER}`] });
});
afterEach(() => vi.unstubAllEnvs());

describe('CRISIS_QUIET_HOLDS_OWNER_CALLS: the shared reader', () => {
  it('on: a crisis record 3 days old holds a call to the owner', async () => {
    ON();
    expect(await toOwner()).toBeNull();
    crisisRecord(3);
    expect(await toOwner()).toBe(QUIET_CALL);
  });

  it('on: a quiet-only record from the reply gate holds it too', async () => {
    ON();
    crisisRecord(2, { source: QUIET_ONLY_SOURCE });
    expect(await toOwner()).toBe(QUIET_CALL);
  });

  it('on: a future quietUntil on minor_care_holds holds it, with no crisis record', async () => {
    ON();
    docs.set(`minor_care_holds/${UID}`, { quietUntil: Date.now() + 3 * DAY });
    expect(await toOwner()).toBe(QUIET_CALL);
    docs.set(`minor_care_holds/${UID}`, { quietUntil: Date.now() - DAY });
    expect(await toOwner()).toBeNull();
  });

  it('on: a crisis 15 days old no longer holds it', async () => {
    ON();
    crisisRecord(15);
    expect(await toOwner()).toBeNull();
  });

  it("on: the owner's number in national, dashed, spaced and +1 forms is held", async () => {
    ON();
    crisisRecord(3);
    for (const form of ['5555550142', '555-555-0142', '(555) 555 0142', '15555550142', OWNER]) {
      expect(await toOwner(form), form).toBe(QUIET_CALL);
    }
  });

  it('on: a call to someone else is not held', async () => {
    ON();
    crisisRecord(3);
    expect(await toOwner(OTHER)).toBeNull();
    expect(await toOwner('555-555-0199')).toBeNull();
  });

  it("on: their own call-me and a crisis text's call-me ring, and read nothing", async () => {
    ON();
    crisisRecord(3);
    store.down = true; // any read would throw and hold
    expect(await toOwner(OWNER, { call: asOwnCallMe({}) })).toBeNull();
    expect(await toOwner(OWNER, { call: asCrisisCallMe({}) })).toBeNull();
    expect(store.reads).toBe(0);
  });

  it('on: no phone on the account (no_verified_phone) is treated as the owner, held on a quiet day', async () => {
    ON();
    docs.set(`bogle_users/${UID}`, {});
    expect(await toOwner(OTHER)).toBeNull();
    crisisRecord(3);
    expect(await toOwner(OTHER)).toBe(QUIET_CALL);
    expect(await toOwner(OWNER)).toBe(QUIET_CALL);
  });

  it('on: only an unverified sponsor-typed phone (no_verified_phone) is treated as the owner, held', async () => {
    ON();
    vi.stubEnv('MESSAGING_PIPELINE', 'on'); // a sponsor's number counts only once its holder verified it
    const SP = 'sponsored_quiet';
    docs.set(`bogle_users/${SP}`, {});
    docs.set(`sponsored_identities/${SP}`, { phoneNumber: OTHER });
    expect(await ownerCallQuiet({ userId: SP, toPhone: OWNER })).toBeNull();
    crisisRecord(3, {}, SP);
    expect(await ownerCallQuiet({ userId: SP, toPhone: OWNER })).toBe(QUIET_CALL);
  });

  it('on: an owner opted out of outreach calls is still held on a quiet day (not_opted_in)', async () => {
    ON();
    docs.set(`bogle_users/${UID}`, {
      linkedIdentifiers: [`phone:${OWNER}`],
      outreachPreferences: { enabled: false, channels: [] },
    });
    expect(await toOwner()).toBeNull();
    crisisRecord(3);
    expect(await toOwner()).toBe(QUIET_CALL);
  });

  it('on: a failed account phone lookup holds the call, with no crisis record read', async () => {
    ON();
    docs.set(`bogle_users/${UID}`, {});
    auth.fails = true;
    expect(await toOwner(OTHER)).toBe(QUIET_CALL);
    expect(logged.map((l) => l.fields)).toEqual([{ outcome: 'quiet_unreadable' }]);
  });

  it('on: a verified phone from the account lookup that is not the number dialled is not held', async () => {
    ON();
    docs.set(`bogle_users/${UID}`, {});
    auth.phone = OWNER;
    crisisRecord(3);
    expect(await toOwner(OTHER)).toBeNull();
    expect(await toOwner(OWNER)).toBe(QUIET_CALL);
  });

  it('on: askedFor alone is no exemption', async () => {
    ON();
    crisisRecord(3);
    expect(await toOwner(OWNER, { call: { askedFor: true } })).toBe(QUIET_CALL);
  });

  it('on: a read that fails holds the call, and the log carries only an outcome', async () => {
    ON();
    store.down = true;
    expect(await toOwner()).toBe(QUIET_CALL);
    expect(logged).toEqual([
      { level: 'warn', fields: { outcome: 'quiet_unreadable' }, msg: 'Owner call held' },
    ]);
  });

  it('on: no database holds the call', async () => {
    ON();
    store.none = true;
    expect(await toOwner()).toBe(QUIET_CALL);
    expect(logged.map((l) => l.fields)).toEqual([{ outcome: 'quiet_unreadable' }]);
  });

  it('the safety read alone: no database reads as quiet, a live one reads the record', async () => {
    const { crisisQuietNow } = await import('../../safety/index.js');
    expect(await crisisQuietNow(null, UID)).toBe(true);
    const live = db() as Parameters<typeof crisisQuietNow>[0];
    expect(await crisisQuietNow(live, UID)).toBe(false);
    crisisRecord(3);
    expect(await crisisQuietNow(live, UID)).toBe(true);
  });

  it('on: the returned error and every log line hold no crisis word, level or session', async () => {
    ON();
    crisisRecord(3, { sessionId: 'session-quiet-1' });
    expect(await toOwner()).toBe(QUIET_CALL);
    store.down = true;
    expect(await toOwner()).toBe(QUIET_CALL);
    const said = JSON.stringify([QUIET_CALL, logged]);
    expect(said).not.toMatch(/crisis|suicid|self.?harm|988|911|severity|session|immediate/i);
    expect(logged.map((l) => l.fields)).toEqual([
      { outcome: 'owner_call_quiet' },
      { outcome: 'quiet_unreadable' },
    ]);
  });

  it('off: nothing is read and nothing is held', async () => {
    crisisRecord(3);
    expect(await toOwner()).toBeNull();
    vi.stubEnv('CRISIS_QUIET_HOLDS_OWNER_CALLS', 'off');
    expect(await toOwner()).toBeNull();
    expect(store.reads).toBe(0);
    expect(logged).toEqual([]);
  });
});
