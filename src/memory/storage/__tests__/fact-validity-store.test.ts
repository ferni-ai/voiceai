/**
 * Issue #4664 Part 2: Firestore store for the nightly fact validity transition job.
 *
 * Uses a strict in-memory Firestore fake that rejects undefined fields at any
 * depth and records every batch update, delete, and commit.
 */
import { describe, expect, it } from 'vitest';
import type { PastTransition } from '../../dynamic/fact-validity-transition.js';
import {
  createFirestoreFactValidityStore,
  FACT_VALIDITY_BATCH_LIMIT,
} from '../fact-validity-store.js';

interface RecordedUpdate {
  path: string;
  data: Record<string, unknown>;
}

function assertNoUndefined(value: unknown, trail = 'root'): void {
  if (value === undefined) throw new Error(`Firestore undefined at ${trail}`);
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      assertNoUndefined(v, `${trail}.${k}`);
    }
  }
}

function fakeDb(
  users: Record<
    string,
    { profile?: Record<string, unknown>; facts?: Record<string, Record<string, unknown>> }
  >
) {
  const updates: RecordedUpdate[] = [];
  const deletes: string[] = [];
  const batchSizes: number[] = [];
  let selectedIdsOnly = false;

  const docSnap = (id: string, data?: Record<string, unknown>) => ({
    id,
    exists: data !== undefined,
    data: () => data,
  });

  const db = {
    collection: (name: string) => {
      if (name !== 'bogle_users') throw new Error(`unexpected collection ${name}`);
      return {
        select: () => {
          selectedIdsOnly = true;
          return {
            limit: (n: number) => ({
              get: async () => ({
                docs: Object.keys(users)
                  .slice(0, n)
                  .map((id) => ({ id })),
              }),
            }),
          };
        },
        doc: (userId: string) => ({
          get: async () => docSnap(userId, users[userId]?.profile),
          collection: (sub: string) => {
            if (sub !== 'dynamic_facts') throw new Error(`unexpected subcollection ${sub}`);
            return {
              limit: (n: number) => ({
                get: async () => ({
                  docs: Object.entries(users[userId]?.facts ?? {})
                    .slice(0, n)
                    .map(([id, data]) => docSnap(id, data)),
                }),
              }),
              doc: (factId: string) => ({ path: `bogle_users/${userId}/dynamic_facts/${factId}` }),
            };
          },
        }),
      };
    },
    batch: () => {
      const staged: RecordedUpdate[] = [];
      return {
        update: (ref: { path: string }, data: Record<string, unknown>) => {
          assertNoUndefined(data, ref.path);
          staged.push({ path: ref.path, data });
        },
        delete: (ref: { path: string }) => {
          deletes.push(ref.path);
        },
        commit: async () => {
          batchSizes.push(staged.length);
          updates.push(...staged);
        },
      };
    },
  };

  return {
    db: db as unknown as FirebaseFirestore.Firestore,
    updates,
    deletes,
    batchSizes,
    wasSelectUsed: () => selectedIdsOnly,
  };
}

describe('createFirestoreFactValidityStore', () => {
  it('lists user IDs using .select() and reads profile timezone / erasing cleanly', async () => {
    const fake = fakeDb({
      u1: { profile: { preferences: { timezone: 'Asia/Tokyo' }, timezone: 'UTC' } },
      u2: { profile: { timezone: 'America/New_York', erasing: true } },
    });
    const store = createFirestoreFactValidityStore(fake.db);

    expect(await store.listUsers(10)).toEqual(['u1', 'u2']);
    expect(fake.wasSelectUsed()).toBe(true);
    expect(await store.userProfile('u1')).toEqual({
      exists: true,
      erasing: false,
      timeZone: 'Asia/Tokyo',
    });
    expect(await store.userProfile('u2')).toEqual({
      exists: true,
      erasing: true,
      timeZone: 'America/New_York',
    });
    expect(await store.userProfile('missing')).toEqual({
      exists: false,
      erasing: false,
      timeZone: undefined,
    });
  });

  it('loads dynamic_facts fields without requiring a composite index', async () => {
    const fake = fakeDb({
      u1: {
        profile: {},
        facts: {
          f1: {
            factType: 'event',
            validAt: '2026-12-09T15:00:00.000Z',
            invalidAt: '2026-12-10T15:00:00.000Z',
          },
          f2: {
            factType: 'state',
            invalidAt: '2027-04-30T15:00:00.000Z',
            validityState: 'past',
          },
        },
      },
    });
    const store = createFirestoreFactValidityStore(fake.db);
    expect(await store.facts('u1')).toEqual([
      {
        id: 'f1',
        entityName: '',
        key: '',
        value: '',
        factType: 'event',
        validAt: '2026-12-09T15:00:00.000Z',
        invalidAt: '2026-12-10T15:00:00.000Z',
      },
      {
        id: 'f2',
        entityName: '',
        key: '',
        value: '',
        factType: 'state',
        invalidAt: '2027-04-30T15:00:00.000Z',
        validityState: 'past',
      },
    ]);
  });

  it('commits updates via cleanForFirestore, omits undefined pastDateLabel, never deletes, and chunks > 400', async () => {
    const fake = fakeDb({ u1: { profile: {} } });
    const store = createFirestoreFactValidityStore(fake.db);

    const transitions: PastTransition[] = [];
    const total = FACT_VALIDITY_BATCH_LIMIT + 25;
    for (let i = 0; i < total; i += 1) {
      transitions.push({
        id: `fact-${i}`,
        validityState: 'past',
        pastAt: '2026-12-11T03:00:00.000Z',
        ...(i === 0 ? { pastDateLabel: 'Thursday (Dec 10)' } : {}),
      });
    }

    await store.markPast('u1', transitions);

    expect(fake.deletes).toEqual([]);
    expect(fake.batchSizes).toEqual([FACT_VALIDITY_BATCH_LIMIT, 25]);
    expect(fake.updates).toHaveLength(total);
    expect(fake.updates[0]).toStrictEqual({
      path: 'bogle_users/u1/dynamic_facts/fact-0',
      data: {
        validityState: 'past',
        pastAt: '2026-12-11T03:00:00.000Z',
        pastDateLabel: 'Thursday (Dec 10)',
      },
    });
    expect(fake.updates[1]).toStrictEqual({
      path: 'bogle_users/u1/dynamic_facts/fact-1',
      data: {
        validityState: 'past',
        pastAt: '2026-12-11T03:00:00.000Z',
      },
    });
    expect(Object.keys(fake.updates[1]!.data)).not.toContain('pastDateLabel');
  });

  it('no-ops cleanly when transitions is empty', async () => {
    const fake = fakeDb({ u1: { profile: {} } });
    const store = createFirestoreFactValidityStore(fake.db);
    await store.markPast('u1', []);
    expect(fake.batchSizes).toEqual([]);
    expect(fake.updates).toEqual([]);
  });
});
