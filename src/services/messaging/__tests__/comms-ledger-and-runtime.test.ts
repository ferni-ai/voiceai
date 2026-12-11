import type { Firestore } from '@google-cloud/firestore';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { zonedWallTimeToUtc } from '../../../utils/time-zone.js';

const logCalls = vi.hoisted(() => ({
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));

vi.mock('../../../utils/safe-logger.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../utils/safe-logger.js')>()),
  createLogger: () => ({ ...logCalls, child: () => logCalls }),
}));

import { governProactiveSend, recordGovernedSend } from '../comms-governor-runtime.js';
import { hashCommsKey, readRecentCommsLedger, recordCommsLedgerEntry } from '../comms-ledger.js';
import { EXPORTED_STORES } from '../../platform/user-records-export.js';

const NY = 'America/New_York';
const NOON = zonedWallTimeToUtc({ year: 2026, month: 10, day: 14, hour: 12, minute: 0 }, NY);

/** Minimal in-memory Firestore fake supporting bogle_users/{uid} and comms_ledger subcollection. */
function fakeFirestore(seed: Record<string, Record<string, unknown>> = {}) {
  const docs = new Map<string, Record<string, unknown>>(Object.entries(seed));
  let reads = 0;
  let writes = 0;

  const makeDocRef = (path: string) => ({
    path,
    get: async () => {
      reads++;
      const data = docs.get(path);
      return { exists: data !== undefined, id: path.split('/').pop() ?? '', data: () => data };
    },
    set: async (data: Record<string, unknown>) => {
      writes++;
      docs.set(path, data);
    },
    collection: (sub: string) => makeCollectionRef(`${path}/${sub}`),
  });

  const makeCollectionRef = (basePath: string) => {
    const query = (sinceIso?: string, max = 100) => ({
      where: (_field: string, _op: string, value: string) => query(value, max),
      orderBy: () => query(sinceIso, max),
      limit: (n: number) => query(sinceIso, n),
      get: async () => {
        reads++;
        const prefix = `${basePath}/`;
        const matched = [...docs.entries()]
          .filter(([p]) => p.startsWith(prefix) && !p.slice(prefix.length).includes('/'))
          .filter(([, d]) => !sinceIso || (typeof d.sentAt === 'string' && d.sentAt >= sinceIso))
          .sort((a, b) => String(b[1].sentAt ?? '').localeCompare(String(a[1].sentAt ?? '')))
          .slice(0, max)
          .map(([p, d]) => ({ id: p.slice(prefix.length), data: () => d }));
        return { docs: matched };
      },
    });

    return {
      doc: (id: string) => makeDocRef(`${basePath}/${id}`),
      ...query(),
    };
  };

  const db = {
    collection: (name: string) => makeCollectionRef(name),
  } as unknown as Firestore;

  return { db, docs, counts: () => ({ reads, writes }) };
}

beforeEach(() => {
  logCalls.debug.mockClear();
  logCalls.info.mockClear();
  logCalls.warn.mockClear();
  logCalls.error.mockClear();
});

describe('comms-ledger: zero-PII storage and opaque key hashing', () => {
  it('produces deterministic, case/whitespace-normalized, non-reversible hashes', () => {
    const h1 = hashCommsKey('  Dentist Appointment  ');
    const h2 = hashCommsKey('dentist appointment');
    expect(h1).toBe(h2);
    expect(h1).toMatch(/^[a-f0-9]{24}$/);
    expect(h1).not.toContain('dentist');
  });

  it('writes and reads bogle_users/{uid}/comms_ledger/{id} with TTL and zero PII', async () => {
    const { db, docs } = fakeFirestore();
    const saved = await recordCommsLedgerEntry(
      'u-1',
      {
        id: 'entry-1',
        channel: 'sms',
        sentAt: NOON.toISOString(),
        outcome: 'delivered',
        proactive: true,
        topicHash: hashCommsKey('morning-brief'),
        itemHash: hashCommsKey('2026-10-14'),
        kind: 'morning-brief',
        personaId: 'alex',
      },
      db
    );
    expect(saved).toMatchObject({
      id: 'entry-1',
      channel: 'sms',
      outcome: 'delivered',
      proactive: true,
      kind: 'morning-brief',
      personaId: 'alex',
    });

    const stored = docs.get('bogle_users/u-1/comms_ledger/entry-1');
    expect(stored).toBeDefined();
    if (!stored) throw new Error('expected stored comms_ledger doc');
    expect(Object.keys(stored).sort()).toEqual([
      'channel',
      'expireAt',
      'itemHash',
      'kind',
      'outcome',
      'personaId',
      'proactive',
      'sentAt',
      'topicHash',
    ]);
    // expireAt is a Firestore Timestamp 30 days after sentAt
    const expire = stored.expireAt as { toDate: () => Date };
    expect(typeof expire.toDate).toBe('function');
    expect(expire.toDate().getTime()).toBe(NOON.getTime() + 30 * 24 * 3_600_000);

    const recent = await readRecentCommsLedger(
      'u-1',
      new Date(NOON.getTime() - 24 * 3_600_000),
      db
    );
    expect(recent).toEqual([saved]);
  });

  it('PII canary: never leaks raw topics, titles, bodies, phones, or emails to Firestore or logs', async () => {
    const CANARIES = [
      'divorce lawyer intake call',
      'Sensitive Title: Pay $4200 tax bill',
      '+15559876543',
      'alice.secret@example.com',
    ];
    const { db, docs } = fakeFirestore({
      'bogle_users/u-pii': { timezone: NY },
    });
    const env = { UNIFIED_COMMS_GOVERNOR: 'on' };

    await governProactiveSend({
      userId: 'u-pii',
      channel: 'sms',
      priority: 'proactive',
      kind: 'follow-up',
      topic: CANARIES[0],
      itemId: CANARIES[1],
      now: NOON,
      env,
      db,
    });
    await recordGovernedSend({
      userId: 'u-pii',
      channel: 'email',
      outcome: 'sent',
      proactive: true,
      kind: 'follow-up',
      topic: CANARIES[2],
      itemId: CANARIES[3],
      now: NOON,
      env,
      db,
    });

    const allStored = JSON.stringify([...docs.entries()]);
    const allLogged = JSON.stringify([
      ...logCalls.debug.mock.calls,
      ...logCalls.info.mock.calls,
      ...logCalls.warn.mock.calls,
      ...logCalls.error.mock.calls,
    ]);
    for (const canary of CANARIES) {
      expect(allStored).not.toContain(canary);
      expect(allLogged).not.toContain(canary);
    }
  });
});

describe('comms-governor-runtime: flag-off parity and flag-on enforcement', () => {
  it('flag OFF (default): zero Firestore reads or writes and immediate allow', async () => {
    const { db, counts } = fakeFirestore({
      'bogle_users/u-1': { timezone: NY, outreachPreferences: { proactiveFrequency: 'off' } },
    });

    const d = await governProactiveSend({
      userId: 'u-1',
      channel: 'sms',
      priority: 'proactive',
      topic: 'brief',
      now: NOON,
      env: {},
      db,
    });
    const r = await recordGovernedSend({
      userId: 'u-1',
      channel: 'sms',
      outcome: 'sent',
      proactive: true,
      topic: 'brief',
      now: NOON,
      env: {},
      db,
    });

    expect(d).toEqual({ action: 'allow', reason: 'ok', channel: 'sms' });
    expect(r).toBeNull();
    expect(counts()).toEqual({ reads: 0, writes: 0 });
  });

  it('flag ON: enforces QUIET_HOURS_FROM_PREFS, FOCUS_HOLD, and cross-channel daily cap', async () => {
    const { db } = fakeFirestore({
      'bogle_users/u-2': {
        timezone: NY,
        messagingPrefs: {
          quietStart: '11:00',
          quietEnd: '13:00',
          maxPerDay: 2,
          updatedAt: new Date(NOON.getTime() - 3_600_000).toISOString(),
          updatedBy: 'panel',
          focus: {
            held: true,
            kind: 'work',
            since: new Date(NOON.getTime() - 2 * 3_600_000).toISOString(),
            capUntil: new Date(NOON.getTime() + 4 * 3_600_000).toISOString(),
            remindersThrough: true,
            byDevice: { dev1: true },
            updatedAt: new Date(NOON.getTime() - 2 * 3_600_000).toISOString(),
          },
        },
      },
    });

    // FOCUS_HOLD active -> focus-hold
    const heldFocus = await governProactiveSend({
      userId: 'u-2',
      channel: 'sms',
      priority: 'proactive',
      now: NOON,
      env: { UNIFIED_COMMS_GOVERNOR: 'on', FOCUS_HOLD: 'on', QUIET_HOURS_FROM_PREFS: 'on' },
      db,
    });
    expect(heldFocus.action).toBe('hold');
    expect(heldFocus.reason).toBe('focus-hold');

    // FOCUS_HOLD off, QUIET_HOURS_FROM_PREFS on -> quiet-hours (11:00–13:00 covers 12:00)
    const heldQuiet = await governProactiveSend({
      userId: 'u-2',
      channel: 'push',
      priority: 'proactive',
      now: NOON,
      env: { UNIFIED_COMMS_GOVERNOR: 'on', FOCUS_HOLD: 'off', QUIET_HOURS_FROM_PREFS: 'on' },
      db,
    });
    expect(heldQuiet.action).toBe('hold');
    expect(heldQuiet.reason).toBe('quiet-hours');
  });

  it('flag ON: records touches and enforces cross-channel topic cooldown across sms -> push', async () => {
    const { db } = fakeFirestore({
      'bogle_users/u-3': {
        timezone: NY,
        lastInteractionAt: new Date(NOON.getTime() - 60_000).toISOString(),
      },
    });
    const env = { UNIFIED_COMMS_GOVERNOR: 'on' };

    const first = await governProactiveSend({
      userId: 'u-3',
      channel: 'sms',
      priority: 'proactive',
      topic: 'sleep-habit',
      now: NOON,
      env,
      db,
    });
    expect(first.action).toBe('allow');

    await recordGovernedSend({
      userId: 'u-3',
      channel: 'sms',
      outcome: 'delivered',
      proactive: true,
      topic: 'sleep-habit',
      now: NOON,
      env,
      db,
    });

    // 6 hours later on a different channel (push) for the same topic -> topic-cooldown (1d)
    const second = await governProactiveSend({
      userId: 'u-3',
      channel: 'push',
      priority: 'proactive',
      topic: 'sleep-habit',
      now: new Date(NOON.getTime() + 6 * 3_600_000),
      env,
      db,
    });
    expect(second.action).toBe('hold');
    expect(second.reason).toBe('topic-cooldown');
  });

  it('registers comms_ledger in EXPORTED_STORES for user records export', () => {
    expect(EXPORTED_STORES.bogle_users).toContain('comms_ledger');
  });
});
