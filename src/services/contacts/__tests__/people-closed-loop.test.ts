import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FACT_VERSION, FACT_VERSION_V1 } from '../../../memory/facts/fact.js';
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

/** A query over the docs right under `path`, as Firestore runs it: document-id order, limit, startAfter. */
const makeQuery = (path: string, after?: string, max?: number) => {
  const query = {
    where: () => query,
    limit: (n: number) => makeQuery(path, after, n),
    startAfter: (snap: { id: string }) => makeQuery(path, snap.id, max),
    get: async () => {
      if (state.failRelationshipsDelete && path.endsWith('/relationships')) {
        throw new Error('relationships sub-store unavailable');
      }
      const depth = path.split('/').length + 1;
      const all = [...state.docs.entries()]
        .filter(([p]) => p.startsWith(`${path}/`) && p.split('/').length === depth)
        .map(([p, d]) => ({ id: p.split('/').pop()!, ref: makeDocRef(p), data: () => d }))
        .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
        .filter((d) => after === undefined || d.id > after);
      const docs = max === undefined ? all : all.slice(0, max);
      return { docs, size: docs.length, empty: docs.length === 0 };
    },
  };
  return query;
};

const makeCol = (path: string) => {
  const query = makeQuery(path);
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

vi.mock('../../../memory/index.js', async () => ({
  isSubjectNamed: (await import('../../../memory/domain/subject-id.js')).isSubjectNamed,
  createFactCopies: (await import('../../../memory/writer/fact-copies.js')).createFactCopies,
  forgottenTopicsOrNull: async () => state.forgottenTopicsResult,
  isForgotten: () => false,
}));

import { mapDynamicFact } from '../../../memory/writer/facts-dual-write.js';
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

  it('removePerson stays non-fatal if a secondary memory sub-store fails, and says it did not finish', async () => {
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
    // no throw, but not a success either: the contact stays so asking again can finish
    expect(result).toMatchObject({ complete: false, relationships: 0, userRelationships: 0 });
    expect(state.docs.has('contact_relationships/rel-alex')).toBe(true);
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

describe('removing someone whose memories run past one page of a store', () => {
  const uid = 'u-many';
  const nina: ContactRelationship = {
    id: 'rel-nina',
    userId: uid,
    contactId: 'rel-nina',
    name: 'Nina',
    relationship: 'friend',
    firstInteraction: new Date('2026-01-01T00:00:00.000Z'),
    interactionCount: 1,
    topics: [],
    recentContext: [],
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  };
  const facts = `bogle_users/${uid}/facts`;
  const dynamic = `bogle_users/${uid}/dynamic_facts`;
  const relationships = `users/${uid}/relationships`;
  const aboutNina = {
    canonical: {
      v: FACT_VERSION,
      subjectId: 'person:nina',
      attribute: 'relation',
      value: 'friend',
    },
    dynamic: { entityName: 'Nina', key: 'relationship', value: 'friend' },
    relationship: { name: 'Nina', relation: 'friend' },
  };

  beforeEach(() => {
    state.docs.clear();
    state.keptContacts = [nina];
    state.savedContacts = [];
    state.failRelationshipsDelete = false;
    state.docs.set('contact_relationships/rel-nina', { userId: uid, name: 'Nina' });
  });

  /** Nina's doc first and last in document-id order, with `filler` other people between. */
  function firstAndLast(path: string, doc: Data, filler: number, other: (n: number) => Data) {
    state.docs.set(`${path}/a-nina`, { ...doc });
    for (let n = 0; n < filler; n++) {
      state.docs.set(`${path}/b${String(n).padStart(4, '0')}`, other(n));
    }
    state.docs.set(`${path}/z-nina`, { ...doc });
  }

  it('R3: forgets her at positions 1 and 502 of every store and says it finished', async () => {
    firstAndLast(facts, aboutNina.canonical, 500, (n) => ({
      v: FACT_VERSION,
      subjectId: `person:p${n}`,
      attribute: 'relation',
      value: 'coworker',
    }));
    firstAndLast(dynamic, aboutNina.dynamic, 500, (n) => ({
      entityName: `P${n}`,
      key: 'relationship',
      value: 'coworker',
    }));
    firstAndLast(relationships, aboutNina.relationship, 200, (n) => ({ name: `P${n}` }));

    const result = await removePerson(uid, 'rel-nina');

    expect(result).toMatchObject({
      relationships: 1,
      canonicalFacts: 2,
      dynamicFacts: 2,
      userRelationships: 2,
      complete: true,
    });
    for (const id of ['a-nina', 'z-nina']) {
      expect(state.docs.get(`${facts}/${id}`)).toMatchObject({ epistemicState: 'retracted' });
      expect(typeof state.docs.get(`${dynamic}/${id}`)?.forgottenAt).toBe('string');
      expect(state.docs.has(`${relationships}/${id}`)).toBe(false);
    }
    expect(state.docs.get(`${facts}/b0000`)).not.toHaveProperty('forgottenAt');
    expect(state.docs.has('contact_relationships/rel-nina')).toBe(false);
  });

  it('R4: a scan stopped by its cap says so and keeps her contact record for a retry', async () => {
    for (const id of ['a-nina', 'b-nina', 'c-nina']) {
      state.docs.set(`${facts}/${id}`, { ...aboutNina.canonical });
    }

    const partial = await removePerson(uid, 'rel-nina', 2);

    expect(partial).toMatchObject({ complete: false, relationships: 0, canonicalFacts: 2 });
    expect(state.docs.get(`${facts}/c-nina`)).not.toHaveProperty('forgottenAt');
    expect(state.docs.has('contact_relationships/rel-nina')).toBe(true);

    // asked again with room to finish: she is still found, and the rest goes
    const retried = await removePerson(uid, 'rel-nina');
    expect(retried).toMatchObject({ complete: true, relationships: 1, canonicalFacts: 1 });
    expect(state.docs.get(`${facts}/c-nina`)).toMatchObject({ epistemicState: 'retracted' });
    expect(state.docs.has('contact_relationships/rel-nina')).toBe(false);
  });
});

describe('removing someone clears canonical facts filed under a key made from their name', () => {
  const uid = 'u-names';
  const at = '2026-12-01T10:00:00.000Z';

  const patch = (doc: string, d: Data) =>
    Object.assign(state.docs.get(`bogle_users/${uid}/${doc}`) ?? {}, d);
  /** One fact about `name` in both stores, the canonical one under the key the writer makes. */
  function save(id: string, entityName: string, flag: 'on' | 'off', v = 2, value = 'Riga') {
    const doc = { entityName, key: 'city', value, extractedAt: at };
    const mapped = mapDynamicFact(doc, 'call-1', id, undefined, { FACT_NAMES_ANY_SCRIPT: flag });
    if (mapped.op === 'noop') throw new Error(`not mapped: ${mapped.reason}`);
    const { subjectId, attribute, sourceRefs } = mapped.proposal;
    state.docs.set(`bogle_users/${uid}/dynamic_facts/${id}`, doc);
    // A v1 fact doesn't say what it was made from
    const filed = v === 2 ? { v: FACT_VERSION, sourceRefs } : { v: FACT_VERSION_V1 };
    state.docs.set(`bogle_users/${uid}/facts/${id}`, { ...filed, subjectId, attribute, value });
  }

  /** The canonical facts still live once the person is removed. */
  async function leftAfterRemoving(name: string, how: 'contact' | 'mentioned') {
    const id = how === 'contact' ? 'rel-1' : mentionedPersonId(name);
    const date = new Date(at);
    const contact: ContactRelationship = {
      id,
      userId: uid,
      contactId: id,
      name,
      relationship: 'friend',
      firstInteraction: date,
      interactionCount: 1,
      topics: [],
      recentContext: [],
      createdAt: date,
      updatedAt: date,
    };
    state.keptContacts = how === 'contact' ? [contact] : [];
    expect(await removePerson(uid, id)).toMatchObject({ complete: true });
    return [...state.docs.entries()]
      .filter(([p, d]) => p.startsWith(`bogle_users/${uid}/facts/`) && !d.forgottenAt)
      .map(([p]) => p.split('/').pop());
  }

  beforeEach(() => {
    state.docs.clear();
    state.savedContacts = [];
    state.failRelationshipsDelete = false;
  });

  const names = [
    ['Mary-Jane', 'off'],
    ["O'Brien", 'off'],
    ['José', 'off'],
    ['Анна-Мария', 'on'],
    ['李明', 'on'],
    ['Łukasz', 'on'],
  ] as const;
  it.each(names.flatMap(([n, f]) => [[n, f, 'contact'] as const, [n, f, 'mentioned'] as const]))(
    '%s (names flag %s), removed as a %s person',
    async (name, flag, how) => {
      save('theirs', name, flag);
      save('other', 'Nadia', flag);
      expect(await leftAfterRemoving(name, how)).toEqual(['other']);
    }
  );

  it('someone else with part of the name stays', async () => {
    save('theirs', 'Ольга Smith', 'on');
    save('smith', 'Smith', 'on');
    save('anna', 'Анна Smith', 'on');
    expect(await leftAfterRemoving('Ольга Smith', 'contact')).toEqual(['smith', 'anna']);
  });

  // Names flag off: the key loses each letter with no a-z form ("entity:ukasz")
  const cut = ['Łukasz', 'Łukasz Nowak', 'Søren', 'Đorđe', 'Ольга Smith'].flatMap((name) =>
    [1, 2].flatMap((v) => (['contact', 'mentioned'] as const).map((how) => ({ name, v, how })))
  );
  it.each(cut)('$name under a cut-down key, v$v fact, $how', async ({ name, v, how }) => {
    save('theirs', name, 'off', v);
    save('other', 'Smith', 'off', v, 'Oslo');
    expect(await leftAfterRemoving(name, how)).toEqual(['other']);
  });

  it("goes when its other source is gone, or is someone else's already forgotten fact", async () => {
    save('theirs', 'Łukasz', 'off');
    save('x', 'Nadia', 'off');
    patch('dynamic_facts/x', { forgottenAt: at });
    const from = ['theirs', 'gone', 'x'];
    patch('facts/theirs', { sourceRefs: from.map((id) => `dynamic_facts:${id}`) });
    expect(await leftAfterRemoving('Łukasz', 'contact')).toEqual(['x']);
  });

  const again = ["O'Brien", 'Łukasz'].flatMap((name) => [1, 2].map((v) => ({ name, v })));
  it.each(again)(
    'asked again, finds $name (v$v) with no dynamic copy live',
    async ({ name, v }) => {
      save('theirs', name, 'off', v);
      patch('dynamic_facts/theirs', { forgottenAt: at });
      expect(await leftAfterRemoving(name, 'mentioned')).toEqual([]);
    }
  );
});
