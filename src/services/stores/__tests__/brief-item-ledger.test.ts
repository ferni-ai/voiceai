/**
 * Per-item morning brief surfacing ledger: exponential backoff (48h -> 96h),
 * max-3-mentions auto-retire, version-change reset, and zero-PII guarantees.
 */
import type { Firestore } from '@google-cloud/firestore';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const logged = vi.hoisted(() => ({
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));
vi.mock('../../../utils/safe-logger.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../utils/safe-logger.js')>()),
  createLogger: () => ({ ...logged, child: () => logged }),
}));

const { applyBriefItemCadence, firestoreBriefItemLedgerStore } =
  await import('../brief-item-ledger.js');

const HOUR_MS = 60 * 60 * 1000;
const BASE = new Date('2026-12-01T13:00:00.000Z');
const atHours = (h: number): Date => new Date(BASE.getTime() + h * HOUR_MS);

function fakeLedgerFirestore() {
  const docs = new Map<string, Record<string, unknown>>();
  const writes: Array<{ path: string; data: Record<string, unknown> }> = [];
  const docRef = (path: string) => ({
    id: path.split('/').pop() ?? '',
    get: async () => ({
      id: path.split('/').pop() ?? '',
      exists: docs.has(path),
      data: () => docs.get(path),
    }),
    set: vi.fn(async (data: Record<string, unknown>, opts?: { merge?: boolean }) => {
      const next = opts?.merge ? { ...(docs.get(path) ?? {}), ...data } : { ...data };
      docs.set(path, next);
      writes.push({ path, data: { ...data } });
    }),
  });
  const collection = (path: string) => ({
    doc: (id: string) => ({
      ...docRef(`${path}/${id}`),
      collection: (sub: string) => collection(`${path}/${id}/${sub}`),
    }),
  });
  return {
    db: { collection } as unknown as Firestore,
    docs,
    writes,
  };
}

function taskDay(ref: string, version: string, title = 'Ship Wave 0') {
  return {
    tasks: [title],
    commitments: [] as string[],
    refs: {
      reminders: [] as unknown[],
      tasks: [{ store: 'tasks', ref, version }],
      commitments: [] as Array<{ store: string; ref: string; version?: string } | undefined>,
    },
  };
}

beforeEach(() => {
  logged.debug.mockClear();
  logged.info.mockClear();
  logged.warn.mockClear();
  logged.error.mockClear();
});

describe('applyBriefItemCadence', () => {
  const version = '2026-11-30T10:00:00.000Z';

  it('enforces Mention 1 -> 48h -> Mention 2 -> 96h -> Mention 3 (finalCheck) -> auto-retire', async () => {
    const { db, docs } = fakeLedgerFirestore();
    const store = firestoreBriefItemLedgerStore(db);
    expect(store).not.toBeNull();
    if (!store) return;

    const day = taskDay('task-1', version);

    // Mention 1: eligible immediately
    const m1 = await applyBriefItemCadence('uid-1', day, store, BASE);
    expect(m1.day.tasks).toEqual(['Ship Wave 0']);
    expect(m1.hasFinalCheck).toBe(false);
    expect(m1.dropped).toEqual({});
    await store.recordSurfaced('uid-1', m1.surfacedRefs, BASE);

    // 48h - 1ms: blocked by backoff
    const beforeM2 = await applyBriefItemCadence(
      'uid-1',
      day,
      store,
      new Date(BASE.getTime() + 48 * HOUR_MS - 1)
    );
    expect(beforeM2.day.tasks).toEqual([]);
    expect(beforeM2.dropped).toEqual({ backoff: 1 });

    // Exactly 48h: Mention 2 eligible (not finalCheck)
    const m2 = await applyBriefItemCadence('uid-1', day, store, atHours(48));
    expect(m2.day.tasks).toEqual(['Ship Wave 0']);
    expect(m2.hasFinalCheck).toBe(false);
    await store.recordSurfaced('uid-1', m2.surfacedRefs, atHours(48));

    // 96h - 1ms after Mention 2 (144h - 1ms): blocked by backoff
    const beforeM3 = await applyBriefItemCadence(
      'uid-1',
      day,
      store,
      new Date(atHours(48).getTime() + 96 * HOUR_MS - 1)
    );
    expect(beforeM3.day.tasks).toEqual([]);
    expect(beforeM3.dropped).toEqual({ backoff: 1 });

    // Exactly 96h after Mention 2 (144h): Mention 3 eligible with finalCheck = true
    const m3 = await applyBriefItemCadence('uid-1', day, store, atHours(144));
    expect(m3.day.tasks).toEqual(['Ship Wave 0']);
    expect(m3.hasFinalCheck).toBe(true);
    await store.recordSurfaced('uid-1', m3.surfacedRefs, atHours(144));

    // After Mention 3: auto-retired with dropReason 'max-mentions' and retireRefs stamped
    const afterM3 = await applyBriefItemCadence('uid-1', day, store, atHours(168));
    expect(afterM3.day.tasks).toEqual([]);
    expect(afterM3.dropped).toEqual({ 'max-mentions': 1 });
    expect(afterM3.retireRefs).toHaveLength(1);
    await store.markRetired('uid-1', afterM3.retireRefs, atHours(168));

    // Subsequent check stays retired and does not re-stamp retiredAt
    const stillRetired = await applyBriefItemCadence('uid-1', day, store, atHours(192));
    expect(stillRetired.day.tasks).toEqual([]);
    expect(stillRetired.dropped).toEqual({ 'max-mentions': 1 });
    expect(stillRetired.retireRefs).toHaveLength(0);

    const [entry] = [...docs.values()];
    expect(entry?.retiredAt).toBe(atHours(168).toISOString());
  });

  it('resets to Mention 1 when the user updates the task (version changes)', async () => {
    const { db } = fakeLedgerFirestore();
    const store = firestoreBriefItemLedgerStore(db);
    expect(store).not.toBeNull();
    if (!store) return;

    const v1Day = taskDay('task-1', version);
    const m1 = await applyBriefItemCadence('uid-1', v1Day, store, BASE);
    await store.recordSurfaced('uid-1', m1.surfacedRefs, BASE);
    await store.recordSurfaced('uid-1', m1.surfacedRefs, atHours(48));
    await store.recordSurfaced('uid-1', m1.surfacedRefs, atHours(144));
    await store.markRetired('uid-1', m1.surfacedRefs, atHours(168));

    const v2Day = taskDay('task-1', '2026-12-08T09:00:00.000Z');
    const reset = await applyBriefItemCadence('uid-1', v2Day, store, atHours(192));
    expect(reset.day.tasks).toEqual(['Ship Wave 0']);
    expect(reset.hasFinalCheck).toBe(false);
    expect(reset.dropped).toEqual({});
  });
});

describe('firestoreBriefItemLedgerStore + zero-PII guarantees', () => {
  it('stores opaque hashed doc IDs and timestamps only — never canary titles or PII', async () => {
    const { db, docs, writes } = fakeLedgerFirestore();
    const store = firestoreBriefItemLedgerStore(db);
    expect(store).not.toBeNull();
    if (!store) return;

    const CANARY_TITLE = 'CANARY_SECRET_TASK_TITLE_XYZ99';
    const CANARY_EMAIL = 'canary-owner@example.com';
    const CANARY_PHONE = '+15550199999';
    const day = taskDay(`${CANARY_TITLE}:${CANARY_EMAIL}`, `edited ${CANARY_PHONE}`, CANARY_TITLE);

    const m1 = await applyBriefItemCadence('uid-1', day, store, BASE);
    await store.recordSurfaced('uid-1', m1.surfacedRefs, BASE);
    await store.recordSurfaced('uid-1', m1.surfacedRefs, atHours(48));
    await store.recordSurfaced('uid-1', m1.surfacedRefs, atHours(144));
    await store.markRetired('uid-1', m1.surfacedRefs, atHours(168));

    expect(docs.size).toBe(1);
    const [[path, stored]] = [...docs.entries()];
    const docId = path.split('/').pop() ?? '';
    expect(path).toMatch(/^bogle_users\/uid-1\/brief_item_ledger\/tasks:[0-9a-f]{24}$/);
    expect(stored).toEqual({
      store: 'tasks',
      refHash: docId.slice('tasks:'.length),
      surfacedCount: 3,
      lastSurfacedAt: atHours(144).toISOString(),
      version: expect.stringMatching(/^h:[0-9a-f]{16}$/),
      retiredAt: atHours(168).toISOString(),
    });

    const serializedWrites = JSON.stringify(writes);
    const serializedDocs = JSON.stringify([...docs.entries()]);
    for (const canary of [CANARY_TITLE, CANARY_EMAIL, CANARY_PHONE]) {
      expect(serializedWrites).not.toContain(canary);
      expect(serializedDocs).not.toContain(canary);
    }
  });

  it('logs zero PII when a ledger read fails', async () => {
    const CANARY_TITLE = 'CANARY_PRIVATE_DIAGNOSIS_NOTE';
    const brokenStore = {
      getMany: vi.fn(async () => {
        throw new Error('firestore unavailable');
      }),
      recordSurfaced: vi.fn(async () => undefined),
      markRetired: vi.fn(async () => undefined),
    };
    const day = taskDay('t-canary', '2026-12-01T00:00:00Z', CANARY_TITLE);
    const res = await applyBriefItemCadence('uid-1', day, brokenStore, BASE);
    expect(res.day.tasks).toEqual([CANARY_TITLE]);
    expect(logged.warn).toHaveBeenCalledTimes(1);
    const logDump = JSON.stringify(logged.warn.mock.calls);
    expect(logDump).not.toContain(CANARY_TITLE);
    expect(logDump).not.toContain('t-canary');
  });
});
