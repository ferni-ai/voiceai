/**
 * style_profile is one of the explicitly erased bogle_users/{uid} subcollections:
 * erased page by page in phase 0 and checked by findUserRecordRemnants, the same
 * way as the ontology stores, not only swept up by the root record's delete.
 */
import { describe, expect, it } from 'vitest';

import {
  ERASED_USER_SUBCOLLECTIONS,
  eraseUserRecord,
  findUserRecordRemnants,
} from '../erase-user-record.js';
import type { OwnedStore } from '../user-stores.js';

const STORES: OwnedStore[] = [{ collection: 'bogle_users', doc: 'uid' }];

/** In-memory Firestore: documents keyed by full path; recursiveDelete drops a path and all under it. */
function fakeFirestore(seed: Record<string, Record<string, unknown>>) {
  const docs = new Map<string, Record<string, unknown>>(Object.entries(seed));
  const deletedPaths: string[] = [];
  const under = (prefix: string) => [...docs.keys()].filter((p) => p.startsWith(`${prefix}/`));

  const makeCollection = (prefix: string): Record<string, unknown> => ({
    path: prefix,
    doc: (id: string) => makeDoc(`${prefix}/${id}`),
    limit: () => ({
      get: async () => {
        const hits = under(prefix);
        return { empty: hits.length === 0, docs: hits.map((p) => ({ ref: makeDoc(p) })) };
      },
    }),
  });

  const makeDoc = (path: string): Record<string, unknown> => ({
    path,
    get: async () => ({ exists: docs.has(path), data: () => docs.get(path) }),
    update: async (data: Record<string, unknown>) => {
      if (!docs.has(path)) throw Object.assign(new Error('5 NOT_FOUND'), { code: 5 });
      docs.set(path, { ...docs.get(path), ...data });
    },
    collection: (sub: string) => makeCollection(`${path}/${sub}`),
    listCollections: async () =>
      [...new Set(under(path).map((p) => p.slice(path.length + 1).split('/')[0]))].map((id) => ({
        id,
      })),
  });

  const db = {
    collection: (name: string) => makeCollection(name),
    recursiveDelete: async (ref: { path: string }) => {
      deletedPaths.push(ref.path);
      for (const p of [ref.path, ...under(ref.path)]) docs.delete(p);
    },
  } as unknown as FirebaseFirestore.Firestore;

  return { db, docs, deletedPaths };
}

describe('style_profile erasure', () => {
  it('is in the explicitly erased subcollections, next to the ontology stores', () => {
    expect(ERASED_USER_SUBCOLLECTIONS).toContain('style_profile');
    expect(ERASED_USER_SUBCOLLECTIONS).toContain('ontology_entities');
    expect(ERASED_USER_SUBCOLLECTIONS).toHaveLength(9);
  });

  it('erases each style_profile document explicitly in phase 0', async () => {
    const { db, docs, deletedPaths } = fakeFirestore({
      'bogle_users/uid-jordan-lee': { displayName: 'Jordan Lee' },
      'bogle_users/uid-jordan-lee/style_profile/current': { v: 2, callsObserved: 6 },
      'bogle_users/uid-jordan-lee/style_profile/endpointing': { endThreshold: 0.2 },
    });

    await eraseUserRecord('uid-jordan-lee', db, STORES, []);

    expect(deletedPaths).toContain('bogle_users/uid-jordan-lee/style_profile/current');
    expect(deletedPaths).toContain('bogle_users/uid-jordan-lee/style_profile/endpointing');
    expect([...docs.keys()].filter((p) => p.includes('/style_profile/'))).toEqual([]);
  });

  it('reports a leftover style_profile document as a remnant', async () => {
    const { db } = fakeFirestore({
      'bogle_users/uid-casey-moss/style_profile/current': { v: 2, callsObserved: 3 },
    });

    expect(await findUserRecordRemnants(db, 'uid-casey-moss', STORES)).toContain(
      'bogle_users/{uid}/style_profile'
    );
  });
});
