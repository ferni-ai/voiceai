/**
 * Unit & transactional integration tests for `src/services/activity/activity-store.ts` (#2959).
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit, 555-0142).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const loggerState = vi.hoisted(() => {
  const calls: Array<{ level: string; args: unknown[] }> = [];
  const modules: string[] = [];
  const make = (level: string) =>
    vi.fn((...args: unknown[]) => {
      calls.push({ level, args });
    });
  const spy = {
    debug: make('debug'),
    info: make('info'),
    warn: make('warn'),
    error: make('error'),
  };
  const createLoggerSpy = vi.fn((opts?: { module?: string } | string) => {
    modules.push(typeof opts === 'string' ? opts : (opts?.module ?? 'unknown'));
    return spy;
  });
  return { calls, modules, spy, createLoggerSpy };
});

vi.mock('../../../utils/safe-logger.js', () => ({
  createLogger: loggerState.createLoggerSpy,
}));

import { firestoreActivityStore } from '../activity-store.js';

const MODULE_LOAD_LOGGER_SNAPSHOT = {
  createLoggerCallCount: loggerState.createLoggerSpy.mock.calls.length,
  registeredModules: [...loggerState.modules],
};

const UID = 'u-sam-rivera';
const CREATED_AT = '2026-10-15T10:00:00.000Z';

function createMemoryFirestore(seed: Record<string, Record<string, unknown>> = {}) {
  const docs = new Map<string, Record<string, unknown>>(
    Object.entries(seed).map(([k, v]) => [k, structuredClone(v)])
  );
  const snap = (path: string) => ({
    id: path.split('/').pop() ?? '',
    exists: docs.has(path),
    data: () => (docs.has(path) ? structuredClone(docs.get(path)) : undefined),
  });

  function colRef(path: string) {
    const query = (
      filters: Array<{ field: string; val: unknown }> = [],
      maxLimit = Infinity
    ): Record<string, unknown> => ({
      where: (field: string, _op: string, val: unknown) =>
        query([...filters, { field, val }], maxLimit),
      limit: (n: number) => query(filters, n),
      doc: (id: string) => docRef(`${path}/${id}`),
      get: async () => {
        const direct = [...docs.keys()]
          .filter((p) => p.startsWith(`${path}/`) && !p.slice(path.length + 1).includes('/'))
          .filter((p) => {
            const d = docs.get(p);
            return filters.every((f) => d?.[f.field] === f.val);
          })
          .sort()
          .slice(0, maxLimit)
          .map(snap);
        return { empty: direct.length === 0, docs: direct };
      },
    });
    return query();
  }

  function docRef(path: string): Record<string, unknown> {
    return {
      path,
      id: path.split('/').pop() ?? '',
      get: async () => snap(path),
      collection: (sub: string) => colRef(`${path}/${sub}`),
    };
  }

  const db = {
    collection: (path: string) => colRef(path),
    runTransaction: async <T>(fn: (tx: Record<string, unknown>) => Promise<T>): Promise<T> =>
      fn({
        get: async (ref: { path: string }) => snap(ref.path),
        set: (ref: { path: string }, data: Record<string, unknown>) => {
          docs.set(ref.path, structuredClone(data));
        },
      }),
  } as unknown as FirebaseFirestore.Firestore;

  return { db, docs };
}

const ACTIVITY_PII = [
  'Sam Rivera',
  'Mia',
  'Biscuit',
  '555-0142',
  'See you at 11am',
  'Confirmed Sunday brunch',
] as const;

function assertZeroActivityPiiLogged(minCalls: number): void {
  expect(loggerState.calls.length).toBeGreaterThanOrEqual(minCalls);
  const serializedLogs = JSON.stringify(loggerState.calls);
  for (const pii of ACTIVITY_PII) {
    expect(serializedLogs).not.toContain(pii);
  }
}

describe('firestoreActivityStore (#2959)', () => {
  beforeEach(() => {
    loggerState.calls.length = 0;
  });

  afterEach(() => {
    if (loggerState.calls.length > 0) {
      assertZeroActivityPiiLogged(1);
    }
  });

  it('runs full transactional lifecycle, appends ordered events, and deduplicates by idempotency key', async () => {
    const { db } = createMemoryFirestore({ [`bogle_users/${UID}`]: { displayName: 'Sam Rivera' } });
    const store = firestoreActivityStore(db);

    const created = await store.apply(UID, {
      op: 'create',
      id: 'act-mia-1',
      key: 'k-create-1',
      source: 'voice',
      at: new Date(CREATED_AT),
      record: {
        kind: 'call',
        subject: { name: 'Mia', contactId: 'c-mia-1', relationship: 'sister' },
        asked: { at: CREATED_AT, sessionId: 'sess-1', words: 'Call Mia at 555-0142 about Sunday' },
      },
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.op).toBe('created');
    expect(created.activity.state).toBe('asked');
    expect(created.event?.seq).toBe(1);

    const dup = await store.apply(UID, {
      op: 'create',
      id: 'act-mia-1',
      key: 'k-create-1',
      source: 'voice',
      at: new Date(CREATED_AT),
      record: {
        kind: 'call',
        subject: { name: 'Mia' },
        asked: { at: CREATED_AT, sessionId: 'sess-1' },
      },
    });
    expect(dup.ok).toBe(true);
    if (dup.ok) {
      expect(dup.op).toBe('noop');
      expect(dup.event).toBeNull();
    }

    const confirmed = await store.apply(UID, {
      op: 'update',
      id: 'act-mia-1',
      key: 'k-confirm-1',
      source: 'voice',
      at: new Date('2026-10-15T10:01:00.000Z'),
      patch: { state: 'confirmed' },
    });
    expect(confirmed.ok).toBe(true);

    const completed = await store.apply(UID, {
      op: 'update',
      id: 'act-mia-1',
      key: 'k-done-1',
      source: 'outbound_call',
      at: new Date('2026-10-15T10:15:00.000Z'),
      patch: {
        state: 'done',
        outcome: {
          status: 'reached',
          summary: 'Confirmed Sunday brunch',
          theySaid: 'See you at 11am',
          actionItems: ['Bring sourdough'],
        },
      },
    });
    expect(completed.ok).toBe(true);
    if (!completed.ok) return;
    expect(completed.activity.state).toBe('done');
    expect(completed.activity.revision).toBe(3);

    const loaded = await store.getById(UID, 'act-mia-1');
    expect(loaded?.outcome?.theySaid).toBe('See you at 11am');

    const listedDone = await store.listByUser(UID, { state: 'done' });
    expect(listedDone.map((a) => a.id)).toEqual(['act-mia-1']);

    const events = await store.listEvents(UID, 'act-mia-1');
    expect(events.map((e) => e.seq)).toEqual([1, 2, 3]);
    expect(events.map((e) => e.to)).toEqual(['asked', 'confirmed', 'done']);

    expect(MODULE_LOAD_LOGGER_SNAPSHOT.createLoggerCallCount).toBeGreaterThanOrEqual(1);
    expect(MODULE_LOAD_LOGGER_SNAPSHOT.registeredModules).toContain('activity-store');
    assertZeroActivityPiiLogged(4);
  });

  it('refuses non-member ids and users currently erasing without writing', async () => {
    const { db, docs } = createMemoryFirestore({
      'bogle_users/u-erasing-sam': { erasing: true },
    });
    const store = firestoreActivityStore(db);

    const anon = await store.apply('anon:session-1', {
      op: 'create',
      key: 'k-1',
      source: 'voice',
      record: {
        kind: 'reminder',
        subject: { name: 'Biscuit' },
        asked: { at: CREATED_AT, sessionId: 's-1' },
      },
    });
    expect(anon).toEqual({ ok: false, reason: 'not_member' });

    const erasing = await store.apply('u-erasing-sam', {
      op: 'create',
      key: 'k-2',
      source: 'voice',
      record: {
        kind: 'reminder',
        subject: { name: 'Biscuit' },
        asked: { at: CREATED_AT, sessionId: 's-1' },
      },
    });
    expect(erasing).toEqual({ ok: false, reason: 'erased' });
    expect(docs.size).toBe(1);
  });

  it('quarantines unreadable docs when listing user activities', async () => {
    const { db } = createMemoryFirestore({
      [`bogle_users/${UID}`]: { displayName: 'Sam Rivera' },
      [`bogle_users/${UID}/activity/corrupt-1`]: { id: 'corrupt-1', v: 99, state: 'invalid' },
    });
    const store = firestoreActivityStore(db);
    expect(await store.listByUser(UID)).toEqual([]);
    expect(loggerState.calls.some((c) => c.level === 'warn')).toBe(true);
    assertZeroActivityPiiLogged(1);
  });
});
