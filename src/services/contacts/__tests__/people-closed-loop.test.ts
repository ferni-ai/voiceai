import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FACT_VERSION } from '../../../memory/facts/fact.js';
import type { ContactRelationship } from '../contact-relationship-service.js';

type Data = Record<string, unknown>;

const state = vi.hoisted(() => ({
  docs: new Map<string, Data>(),
  keptContacts: [] as ContactRelationship[],
  savedContacts: [] as Array<{
    id: string;
    userId: string;
    displayName: string;
    createdAt: string;
    updatedAt: string;
  }>,
  failRelationshipsDelete: false,
  forgottenTopicsResult: [] as string[] | null,
}));

const makeDocRef = (path: string) => ({
  path,
  id: path.split('/').pop(),
  get: async () => ({
    exists: state.docs.has(path),
    id: path.split('/').pop(),
    data: () => state.docs.get(path),
  }),
  set: async (d: Data, opts?: { merge?: boolean }) => {
    state.docs.set(path, opts?.merge ? { ...(state.docs.get(path) ?? {}), ...d } : { ...d });
  },
  update: async (patch: Data) => {
    state.docs.set(path, { ...(state.docs.get(path) ?? {}), ...patch });
  },
  delete: async () => {
    state.docs.delete(path);
  },
});

const makeCol = (path: string) => {
  const query = {
    where: () => query,
    limit: () => query,
    get: async () => {
      if (state.failRelationshipsDelete && path.endsWith('/relationships')) {
        throw new Error('relationships sub-store unavailable');
      }
      const depth = path.split('/').length + 1;
      const docs = [...state.docs.entries()]
        .filter(([p]) => p.startsWith(`${path}/`) && p.split('/').length === depth)
        .map(([p, d]) => ({ id: p.split('/').pop()!, ref: makeDocRef(p), data: () => d }));
      return { docs, size: docs.length, empty: docs.length === 0 };
    },
  };
  return {
    ...query,
    doc: (id: string) => ({
      ...makeDocRef(`${path}/${id}`),
      collection: (sub: string) => makeCol(`${path}/${id}/${sub}`),
    }),
  };
};

const fakeDb = vi.hoisted(() => ({
  collection: (name: string) => makeCol(name),
  batch: () => {
    const ops: Array<() => void> = [];
    return {
      update: (ref: { path: string }, patch: Data) =>
        ops.push(() => state.docs.set(ref.path, { ...(state.docs.get(ref.path) ?? {}), ...patch })),
      delete: (ref: { path: string }) => ops.push(() => state.docs.delete(ref.path)),
      commit: async () => ops.forEach((op) => op()),
    };
  },
  runTransaction: async <T>(fn: (tx: unknown) => Promise<T>) =>
    fn({
      get: async (ref: { get: () => Promise<unknown> }) => ref.get(),
      set: (ref: { path: string }, d: Data, opts?: { merge?: boolean }) =>
        state.docs.set(ref.path, opts?.merge ? { ...(state.docs.get(ref.path) ?? {}), ...d } : d),
    }),
}));

vi.mock('../../../utils/firestore-utils.js', () => ({
  getFirestoreDb: () => fakeDb,
}));

vi.mock('@google-cloud/firestore', () => ({
  Firestore: class {
    collection = (name: string) => fakeDb.collection(name);
    batch = () => fakeDb.batch();
    runTransaction = <T>(fn: (tx: unknown) => Promise<T>) => fakeDb.runTransaction(fn);
  },
}));

vi.mock('../contact-relationship-service.js', () => ({
  loadContacts: async () => ({ ok: true, contacts: state.keptContacts }),
  getContact: async (_uid: string, id: string) =>
    state.keptContacts.find((c) => c.id === id) ?? null,
  forgetContact: vi.fn(),
  clearCache: vi.fn(),
}));

vi.mock('../../identity/contacts/contacts-management.js', () => ({
  loadUserContacts: async () => ({ ok: true, contacts: state.savedContacts }),
  getUserContacts: async () => state.savedContacts,
  deleteContact: vi.fn(),
}));

vi.mock('../../../memory/index.js', () => ({
  forgottenTopicsOrNull: async () => state.forgottenTopicsResult,
  isForgotten: () => false,
}));

import { listPeople, mentionedPersonId } from '../people-list.js';
import { removePerson } from '../person-removal.js';

describe('People closed loop: voice-mention merge & deletion cascade', () => {
  const uid = 'u-people';

  beforeEach(() => {
    state.docs.clear();
    state.keptContacts = [];
    state.savedContacts = [];
    state.failRelationshipsDelete = false;
    state.forgottenTopicsResult = [];
  });

  it('listPeople merges voice-mentioned people from dynamic_facts, deduplicates case-insensitively, and excludes forgottenAt', async () => {
    state.keptContacts = [
      {
        id: 'rel-1',
        userId: uid,
        contactId: 'rel-1',
        name: 'Elena',
        relationship: 'friend',
        firstInteraction: new Date('2026-01-01T00:00:00.000Z'),
        interactionCount: 2,
        topics: [],
        recentContext: [],
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
        updatedAt: new Date('2026-01-01T00:00:00.000Z'),
      },
    ];
    state.docs.set(`bogle_users/${uid}/dynamic_facts/f1`, {
      entityName: 'elena',
      factType: 'relationship',
      key: 'relationship',
      value: 'college friend',
      confidence: 0.9,
      extractedAt: '2026-12-01T10:00:00.000Z',
    });
    state.docs.set(`bogle_users/${uid}/dynamic_facts/f2`, {
      entityName: 'Marcus',
      factType: 'relationship',
      key: 'relationship',
      value: 'older brother',
      confidence: 0.95,
      extractedAt: '2026-12-02T10:00:00.000Z',
    });
    state.docs.set(`bogle_users/${uid}/dynamic_facts/f3`, {
      entityName: 'Jordan',
      factType: 'relationship',
      key: 'relationship',
      value: 'former neighbor',
      confidence: 0.9,
      forgottenAt: '2026-12-03T10:00:00.000Z',
    });

    const people = await listPeople(uid);

    expect(people.map((p) => p.name)).toEqual(['Elena', 'Marcus']);
    const marcus = people.find((p) => p.name === 'Marcus');
    expect(marcus?.source).toBe('mentioned');
    expect(marcus?.relationship).toBe('family');
    expect(marcus?.id).toBe(mentionedPersonId('Marcus'));
  });

  it('removePerson cascades soft-forget to dynamic_facts, canonical facts, and deletes users/{uid}/relationships', async () => {
    state.keptContacts = [
      {
        id: 'rel-marcus',
        userId: uid,
        contactId: 'rel-marcus',
        name: 'Marcus',
        relationship: 'family',
        firstInteraction: new Date('2026-01-01T00:00:00.000Z'),
        interactionCount: 1,
        topics: [],
        recentContext: [],
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
        updatedAt: new Date('2026-01-01T00:00:00.000Z'),
      },
    ];
    state.docs.set(`contact_relationships/rel-marcus`, { userId: uid, name: 'Marcus' });
    state.docs.set(`bogle_users/${uid}/dynamic_facts/df-m`, {
      entityName: 'Marcus',
      factType: 'relationship',
      key: 'relationship',
      value: 'brother',
    });
    state.docs.set(`bogle_users/${uid}/facts/cf-m`, {
      v: FACT_VERSION,
      subjectId: 'person:marcus',
      attribute: 'relation',
      value: 'brother',
      forgottenAt: null,
    });
    state.docs.set(`users/${uid}/relationships/r-m`, { name: 'Marcus', relation: 'brother' });

    const result = await removePerson(uid, 'rel-marcus');

    expect(result).toMatchObject({
      relationships: 1,
      dynamicFacts: 1,
      canonicalFacts: 1,
      userRelationships: 1,
    });
    expect(typeof state.docs.get(`bogle_users/${uid}/dynamic_facts/df-m`)?.forgottenAt).toBe(
      'string'
    );
    expect(state.docs.get(`bogle_users/${uid}/facts/cf-m`)).toMatchObject({
      retractedByUser: true,
      epistemicState: 'retracted',
    });
    expect(state.docs.has(`users/${uid}/relationships/r-m`)).toBe(false);
  });

  it('removePerson stays non-fatal if a secondary memory sub-store fails', async () => {
    state.failRelationshipsDelete = true;
    state.keptContacts = [
      {
        id: 'rel-alex',
        userId: uid,
        contactId: 'rel-alex',
        name: 'Clara',
        relationship: 'friend',
        firstInteraction: new Date('2026-01-01T00:00:00.000Z'),
        interactionCount: 0,
        topics: [],
        recentContext: [],
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
        updatedAt: new Date('2026-01-01T00:00:00.000Z'),
      },
    ];
    state.docs.set(`contact_relationships/rel-alex`, { userId: uid, name: 'Clara' });

    const result = await removePerson(uid, 'rel-alex');
    expect(result).toMatchObject({ relationships: 1, userRelationships: 0 });
  });

  it('listPeople fails closed and returns no voice-mentioned people when forgottenTopicsOrNull returns null', async () => {
    state.forgottenTopicsResult = null;
    state.docs.set(`bogle_users/${uid}/dynamic_facts/f-closed`, {
      entityName: 'Sarah',
      factType: 'relationship',
      key: 'relationship',
      value: 'sister',
      confidence: 0.9,
      extractedAt: '2026-12-02T10:00:00.000Z',
    });

    const people = await listPeople(uid);
    expect(people).toEqual([]);
  });

  it('removePerson with mentioned_<hash> soft-forgets Wave-2 facts matched by subjectId', async () => {
    const sarahId = mentionedPersonId('Sarah');
    state.docs.set(`bogle_users/${uid}/facts/cf-sarah`, {
      v: FACT_VERSION,
      subjectId: 'person:sarah',
      attribute: 'relation',
      value: 'sister',
      forgottenAt: null,
    });

    const result = await removePerson(uid, sarahId);
    expect(result).toMatchObject({ canonicalFacts: 1 });
    expect(state.docs.get(`bogle_users/${uid}/facts/cf-sarah`)).toMatchObject({
      retractedByUser: true,
      epistemicState: 'retracted',
    });
  });
});
