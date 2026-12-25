import { beforeEach, describe, expect, it, vi } from 'vitest';

// A fake Firestore holding one person's owner_reports: create() refuses a key that is there.
const docs = new Map<string, Record<string, unknown>>();
const safeUpdate = vi.fn((ref: { key: string }, data: Record<string, unknown>) => {
  docs.set(ref.key, { ...docs.get(ref.key), ...data });
  return Promise.resolve();
});

function reportDoc(key: string) {
  return {
    key,
    create: (data: Record<string, unknown>) => {
      if (docs.has(key)) return Promise.reject(Object.assign(new Error('exists'), { code: 6 }));
      docs.set(key, data);
      return Promise.resolve();
    },
  };
}

const fakeDb = {
  collection: () => ({
    doc: () => ({
      collection: () => ({
        doc: reportDoc,
        where: () => ({
          where: () => ({
            orderBy: () => ({
              get: () =>
                Promise.resolve({
                  docs: [...docs.entries()].map(([id, data]) => ({ id, data: () => data })),
                }),
            }),
          }),
        }),
      }),
    }),
  }),
};

vi.mock('../../../utils/firestore-utils.js', () => ({ getFirestoreDb: () => fakeDb }));
vi.mock('../../../utils/safe-firestore.js', () => ({ safeUpdate }));

const { firestoreOwnerReportStore } = await import('../owner-report-store.js');

const report = {
  userId: 'user-1',
  source: 'workflow' as const,
  sourceId: 'exec-1',
  headline: 'Your "Morning lights" routine ran.',
  needsYou: false,
};
const now = new Date('2026-12-13T09:00:00Z');

describe('owner report store', () => {
  beforeEach(() => {
    docs.clear();
    safeUpdate.mockClear();
  });

  it('claims a report once: a second worker reporting the same run gets null', async () => {
    const store = firestoreOwnerReportStore();
    expect(store).not.toBeNull();
    const first = await store!.claim(report, 'workflow_exec-1', now);
    expect(first).toEqual({ ...report, key: 'workflow_exec-1', at: now.toISOString(), told: null });
    expect(await store!.claim(report, 'workflow_exec-1', now)).toBeNull();
    expect(docs.size).toBe(1);
  });

  it('passes on errors other than already-exists', async () => {
    docs.clear();
    const store = firestoreOwnerReportStore()!;
    const broken = vi.spyOn(fakeDb, 'collection').mockImplementationOnce(() => {
      throw Object.assign(new Error('unavailable'), { code: 14 });
    });
    await expect(store.claim(report, 'k', now)).rejects.toThrow('unavailable');
    broken.mockRestore();
  });

  it('marks the channel it was told on', async () => {
    const store = firestoreOwnerReportStore()!;
    await store.claim(report, 'workflow_exec-1', now);
    await store.markTold('user-1', 'workflow_exec-1', 'push');
    expect(docs.get('workflow_exec-1')?.told).toBe('push');
  });

  it('reads back reports and drops documents that are not reports', async () => {
    const store = firestoreOwnerReportStore()!;
    await store.claim(report, 'workflow_exec-1', now);
    docs.set('junk', { userId: 'user-1', source: 'mystery', at: now.toISOString() });
    const out = await store.between('user-1', new Date(0), new Date('2027-01-01'));
    expect(out.map((r) => r.key)).toEqual(['workflow_exec-1']);
  });
});
