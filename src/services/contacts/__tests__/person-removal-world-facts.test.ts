/** Removing someone closes the world facts about them. Everyone here is invented. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mentionedPersonId } from '../people-list.js';
import { removePerson } from '../person-removal.js';

type Data = Record<string, unknown>;
interface Doc {
  id: string;
  ref: string;
  data: () => Data;
}

const state = vi.hoisted(() => ({
  docs: new Map<string, Record<string, unknown>>(),
  contacts: [] as Array<{ id: string; name: string }>,
  failing: '',
}));

vi.mock('@google-cloud/firestore', () => {
  const query = (path: string, after = ''): Record<string, unknown> => ({
    limit: () => query(path, after),
    startAfter: (last: Doc) => query(path, last.id),
    where: () => query(path, after),
    get: async () => {
      if (state.failing && path.endsWith(state.failing)) throw new Error('unavailable');
      const docs = [...state.docs.keys()]
        .filter((p) => p.slice(0, p.lastIndexOf('/')) === path)
        .map((ref) => ({ id: ref.split('/').at(-1) ?? '', ref, data: () => state.docs.get(ref) }))
        .filter((d) => d.id > after);
      return { docs, size: docs.length };
    },
    doc: (id: string) => ({ collection: (sub: string) => query(`${path}/${id}/${sub}`) }),
  });
  return {
    Firestore: class {
      collection = (name: string) => query(name);
      batch = () => ({
        update: (ref: string, patch: Data) =>
          state.docs.set(ref, { ...state.docs.get(ref), ...patch }),
        delete: (ref: string) => state.docs.delete(ref),
        commit: async () => undefined,
      });
      runTransaction = async () => undefined;
    },
  };
});

vi.mock('../contact-relationship-service.js', () => ({
  loadContacts: async () => ({ ok: true, contacts: state.contacts }),
  getContact: async (_uid: string, id: string) => state.contacts.find((c) => c.id === id) ?? null,
  forgetContact: vi.fn(),
  clearCache: vi.fn(),
}));

vi.mock('../../identity/contacts/contacts-management.js', () => ({
  loadUserContacts: async () => ({ ok: true, contacts: [] }),
  getUserContacts: async () => [],
  deleteContact: vi.fn(),
}));

vi.mock('../../../memory/index.js', async () => ({
  ...(await import('../../../memory/domain/subject-id.js')),
  createFactCopies: (await import('../../../memory/writer/fact-copies.js')).createFactCopies,
}));

const PATH = 'bogle_users/u-world/world_facts';
const put = (id: string, subject: string, attribute: string, value: string, more: Data = {}) =>
  state.docs.set(`${PATH}/${id}`, {
    subject,
    subjectKey: subject === 'self' ? 'self' : `person:${subject.toLowerCase()}`,
    attribute,
    value,
    validTo: null,
    ...more,
  });
const get = (id: string): Data => state.docs.get(`${PATH}/${id}`) ?? {};

describe('removing someone and their world facts', () => {
  beforeEach(() => {
    state.docs.clear();
    state.failing = '';
    state.contacts = [
      { id: 'c-nadia', name: 'Nadia' },
      { id: 'c-imogen', name: 'Imogen' },
    ];
    put('interview', 'Nadia', 'event', 'job interview');
    put('old-job', 'Nadia', 'job', 'baker', { validTo: '2026-01-05T00:00:00.000Z' });
    put('gone', 'Nadia', 'job', 'pilot', { forgottenAt: '2026-01-01T00:00:00.000Z' });
    put('friend', 'Imogen', 'event', 'dinner with Nadia');
    put('avoid', 'self', 'thread', 'avoid: Nadia');
  });

  it('closes hers, ended ones too, and leaves everyone else and what they asked to avoid', async () => {
    const removed = await removePerson('u-world', 'c-nadia');
    expect(removed).toMatchObject({ worldFacts: 2, relationships: 1, complete: true });
    expect(get('interview').forgottenAt).toEqual(expect.any(String));
    expect(get('interview').validTo).toBe(get('interview').forgottenAt);
    expect(get('old-job').forgottenAt).toEqual(expect.any(String));
    expect(get('old-job').validTo).toBe('2026-01-05T00:00:00.000Z');
    expect(get('gone').forgottenAt).toBe('2026-01-01T00:00:00.000Z');
    for (const id of ['friend', 'avoid']) {
      expect(get(id).validTo).toBeNull();
      expect(get(id).forgottenAt).toBeUndefined();
    }
  });

  it('finds someone known only from calls, by the id their name gives', async () => {
    state.contacts = [];
    const removed = await removePerson('u-world', mentionedPersonId('nadia'));
    expect(removed).toMatchObject({ worldFacts: 2, complete: true });
    expect(get('friend').forgottenAt).toBeUndefined();
  });

  it("says it did not finish when they can't be read, so asking again can", async () => {
    state.failing = '/world_facts';
    const first = await removePerson('u-world', 'c-nadia');
    expect(first).toMatchObject({ worldFacts: 0, relationships: 0, complete: false });
    state.failing = '';
    expect(await removePerson('u-world', 'c-nadia')).toMatchObject({ worldFacts: 2 });
  });
});
