/**
 * What the caller takes back in a call leaves the one store too. Each path runs its real
 * Firestore adapter over an in-memory Firestore, and what is left is read the way a call
 * reads it: loadRecallSnapshot with MEMORY_ONE_STORE=on. Fictional caller only.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Data = Record<string, unknown>;
const fs = vi.hoisted(() => ({
  docs: new Map<string, Record<string, unknown>>(),
  failTx: false,
  failRead: '',
}));

vi.mock('../../retrieval/conversation-index.js', () => ({
  removeConversationDocument: async () => undefined,
}));
vi.mock('../../retrieval/semantic-memory-search.js', () => ({
  removeIndexedMemory: async () => undefined,
}));
vi.mock('../../../utils/firestore-utils.js', () => {
  /** Applies a patch; an arrayUnion sentinel (not under test here) is stored as given. */
  const write = (path: string, patch: Data, merge = true) =>
    fs.docs.set(path, merge ? { ...(fs.docs.get(path) ?? {}), ...patch } : { ...patch });
  const snap = (path: string) => ({
    id: path.split('/').pop() as string,
    exists: fs.docs.has(path),
    data: () => fs.docs.get(path) && { ...fs.docs.get(path) },
  });
  const docRef = (path: string): Data => ({
    id: path.split('/').pop(),
    path,
    collection: (name: string) => collectionRef(`${path}/${name}`),
    get: async () => snap(path),
    set: async (data: Data, opts?: { merge?: boolean }) => write(path, data, !!opts?.merge),
    update: async (patch: Data) => {
      if (!fs.docs.has(path)) throw new Error(`NOT_FOUND ${path}`);
      write(path, patch);
    },
  });
  const query = (path: string, filters: Array<[string, unknown]> = [], max = Infinity): Data => ({
    where: (f: string, _op: string, v: unknown) => query(path, [...filters, [f, v]], max),
    orderBy: () => query(path, filters, max),
    limit: (n: number) => query(path, filters, n),
    get: async () => {
      if (path === fs.failRead) throw new Error('UNAVAILABLE');
      const depth = path.split('/').length + 1;
      const docs = [...fs.docs.entries()]
        .filter(([p]) => p.startsWith(`${path}/`) && p.split('/').length === depth)
        .filter(([, d]) => filters.every(([f, v]) => d[f] === v))
        .slice(0, max)
        .map(([p]) => ({ ...snap(p), ref: docRef(p) }));
      return { docs, empty: docs.length === 0, size: docs.length };
    },
  });
  const collectionRef = (path: string): Data => ({
    ...query(path),
    doc: (id: string) => docRef(`${path}/${id}`),
  });
  const db = {
    collection: (name: string) => collectionRef(name),
    batch: () => {
      const ops: Array<() => void> = [];
      return {
        update: (r: { path: string }, patch: Data) => ops.push(() => write(r.path, patch)),
        set: (r: { path: string }, data: Data) => ops.push(() => write(r.path, data, false)),
        create: (r: { path: string }, data: Data) => ops.push(() => write(r.path, data, false)),
        commit: async () => ops.forEach((op) => op()),
      };
    },
    runTransaction: async <T>(fn: (tx: Data) => Promise<T>): Promise<T> => {
      if (fs.failTx) throw new Error('transaction aborted');
      return fn({
        get: async (r: { path: string }) => snap(r.path),
        set: (r: { path: string }, data: Data, opts?: { merge?: boolean }) =>
          write(r.path, data, !!opts?.merge),
      });
    },
  };
  return { getFirestoreDb: () => db, cleanForFirestore: (d: Data) => d };
});

import { initialBelief } from '../../domain/belief.js';
import { buildProvenanceSpan } from '../../domain/provenance.js';
import { supersedeNewFacts } from '../../dynamic/fact-supersession.js';
import { FACT_VERSION, toClaim } from '../../facts/fact.js';
import { disputeForCaller } from '../../recall/dispute.js';
import { loadRecallSnapshot } from '../../recall/session-recall.js';
import { closeInOneStore } from '../close-in-one-store.js';
import { firestoreDisputeStore } from '../dispute-store.js';
import { firestoreSupersessionStore } from '../supersession-store.js';
import { firestoreActionStore } from '../../../api/routes/known-action-store.js';
import { firestoreRepairStore } from '../../../agents/personas/friend-repair-store.js';

const AT = '2026-11-10T19:00:00.000Z';
const user = 'member-withdraw-1';
const root = `bogle_users/${user}`;

/** A claim as the backfill or the dual write stores it. */
function claim(id: string, over: Data): void {
  fs.docs.set(`${root}/facts/${id}`, {
    v: FACT_VERSION,
    subjectId: 'self',
    attribute: 'other',
    value: 'x',
    validFrom: AT,
    validTo: null,
    learnedAt: AT,
    retiredAt: null,
    supersededBy: null,
    sourceEpisodeId: null,
    source: 'after_call',
    provenance: 'user_said',
    confidence: 0.9,
    sensitive: false,
    forgottenAt: null,
    lastConfirmedAt: AT,
    provenanceSpan: buildProvenanceSpan({
      speaker: 'caller',
      sourceKind: 'after_call_summary',
      utteredAt: AT,
      kind: 'evidence',
      sessionId: 'call-1',
      quote: 'a made-up line',
    }),
    corroborations: [],
    belief: initialBelief({ kind: 'claim', speaker: 'caller', confidence: 0.9 }),
    epistemicState: 'asserted',
    agmLastOp: 'EXP',
    scope: [],
    supersedesIds: [],
    contradictsIds: [],
    derivedFromIds: [],
    confirmationState: 'not_required',
    retractedByUser: false,
    sourceRefs: [],
    ...over,
  });
}

/** What the next call can recall, history included (ONE_STORE_FIDELITY). */
async function recalledFacts() {
  const docs = [...fs.docs.entries()].filter(([p]) => p.startsWith(`${root}/facts/`));
  const store = {
    facts: async () => [],
    summaries: async () => [],
    forgotten: async () => [],
    canonicalFacts: async () => docs.map(([p, data]) => ({ id: p.split('/').pop()!, data })),
  };
  const env = { MEMORY_ONE_STORE: 'on', ONE_STORE_FIDELITY: 'on' };
  return (await loadRecallSnapshot(store, user, 3, env)).facts;
}

async function recalled(): Promise<string[]> {
  return (await recalledFacts()).map((f) => `${f.entity}: ${f.value}`).sort();
}

beforeEach(() => {
  fs.docs.clear();
  fs.failTx = false;
  fs.failRead = '';
  fs.docs.set(`${root}/dynamic_facts/f1`, {
    entityName: 'user',
    key: 'project',
    value: 'reviewing contracts',
    extractedAt: AT,
  });
  claim('c-kept', { value: 'pet: Biscuit', sourceRefs: ['dynamic_facts:f2'] });
  claim('c-taken', { value: 'project: reviewing contracts', sourceRefs: ['dynamic_facts:f1'] });
});

describe('what the caller takes back leaves the one store', () => {
  it('a spoken denial, when only the old label had the denied word', async () => {
    const old = { entityName: 'user', key: 'contracts_for', value: 'Fernmere Press' };
    fs.docs.set(`${root}/dynamic_facts/f1`, { ...old, extractedAt: AT });
    claim('c-taken', {
      attribute: 'employer',
      value: 'Fernmere Press',
      sourceRefs: ['dynamic_facts:f1'],
    });
    expect(await recalled()).toEqual(['User: Biscuit', 'User: Fernmere Press']);
    const reply = 'How did you get on with those contracts?';
    const result = await disputeForCaller(user, 'What contracts?', reply, firestoreDisputeStore);
    expect(result.kind).toBe('disputed');
    expect(await recalled()).toEqual(['User: Biscuit']);
    expect(fs.docs.get(`${root}/facts/c-taken`)?.epistemicState).toBe('retracted');
  });

  it('a denial about three facts is not too broad because each is stored twice', async () => {
    for (const [i, value] of ['signing contracts', 'filing contracts'].entries()) {
      const id = `g${i}`;
      fs.docs.set(`${root}/dynamic_facts/${id}`, { entityName: 'user', key: 'task', value });
      claim(`c-${id}`, { value: `task: ${value}`, sourceRefs: [`dynamic_facts:${id}`] });
    }
    const reply = 'How did you get on with those contracts?';
    const result = await disputeForCaller(user, 'What contracts?', reply, firestoreDisputeStore);
    expect(result.kind).toBe('disputed');
    expect(await recalled()).toEqual(['User: Biscuit']);
  });

  it('a correction in the call', async () => {
    await firestoreRepairStore.retire(user, ['f1'], 'correction-1', AT);
    expect(await recalled()).toEqual(['User: Biscuit']);
  });

  it('a claim that lost its source ref is found by what it says', async () => {
    claim('c-taken', { value: 'project: reviewing contracts', sourceRefs: [] });
    await firestoreRepairStore.retire(user, ['f1'], 'correction-1', AT);
    expect(await recalled()).toEqual(['User: Biscuit']);
  });

  it('the one-store copy failing leaves the mark on the document standing', async () => {
    claim('c-taken', { value: 'project: reviewing contracts', sourceRefs: ['dynamic_facts:f1'] });
    fs.failTx = true; // the generation write fails, the way a contended transaction does
    await expect(firestoreRepairStore.retire(user, ['f1'], 'c', AT)).resolves.toBeUndefined();
    expect(fs.docs.get(`${root}/dynamic_facts/f1`)?.correctedAt).toBe(AT);
  });
});

describe('a world fact the caller takes back', () => {
  beforeEach(() => {
    fs.docs.clear();
    fs.docs.set(`${root}/world_facts/w1`, {
      subject: 'Maya',
      relation: 'sister',
      attribute: 'location',
      value: 'Boston',
      validTo: null,
    });
    const maya = { subjectId: 'person:maya' };
    claim('c-city', {
      ...maya,
      attribute: 'city',
      value: 'Boston',
      sourceRefs: ['world_facts:w1'],
    });
    claim('c-rel', {
      ...maya,
      attribute: 'relation',
      value: 'sister',
      sourceRefs: ['world_facts:w1'],
    });
  });

  it('denied: everything that document said goes', async () => {
    expect(await recalled()).toEqual(['Maya: Boston', 'Maya: sister']);
    await firestoreDisputeStore.markWorldFacts?.(user, ['w1'], AT, true);
    expect(await recalled()).toEqual([]);
  });

  it('denied, but another fact also says who she is: that stays', async () => {
    fs.docs.get(`${root}/facts/c-rel`)!.sourceRefs = ['world_facts:w1', 'world_facts:w2'];
    await firestoreDisputeStore.markWorldFacts?.(user, ['w1'], AT, true);
    expect(await recalled()).toEqual(['Maya: sister']);
  });

  it('forgotten on the memory page', async () => {
    await firestoreActionStore.world.forget(user, 'w1', AT, false);
    expect(await recalled()).toEqual([]);
  });

  it('corrected on the memory page: the old city goes, she is still the sister', async () => {
    const close = [{ id: 'w1', validTo: AT, supersededBy: 'w9' }];
    await firestoreActionStore.world.apply(user, { create: [], close, refresh: [] });
    expect(await recalled()).toEqual(['Maya: sister']);
  });
});

describe('a fact a newer one replaced after the call', () => {
  const NOW = '2026-12-02T20:00:00.000Z';
  const plan = 'training plan: ten kilometres in May';
  const ref = { sourceRefs: ['dynamic_facts:old'] };

  /** A dynamic fact as extraction stores it; the older ones a month before the newer. */
  const dynamic = (id: string, key: string, value: string, extractedAt = AT): unknown =>
    fs.docs.set(`${root}/dynamic_facts/${id}`, { entityName: 'user', key, value, extractedAt });

  /** The after-call pass over the real store; the model says every older fact is replaced. */
  const afterCall = async (validity = false): Promise<number> =>
    supersedeNewFacts(user, {
      store: firestoreSupersessionStore,
      llm: async () => '[{"older": "O1", "newer": "N1"}]',
      since: new Date('2026-12-01T00:00:00.000Z'),
      now: new Date(NOW),
      validity,
    });

  beforeEach(() => {
    fs.docs.clear();
    dynamic('old', 'training plan', 'ten kilometres in May');
    dynamic('new', 'training plan', 'half marathon in September', '2026-12-02T19:00:00.000Z');
    claim('c-new', {
      value: 'training plan: half marathon in September',
      sourceRefs: ['dynamic_facts:new'],
    });
  });

  const stored = (id: string) => fs.docs.get(`${root}/facts/${id}`);

  it('is closed as history: past tense, not taken back', async () => {
    claim('c-old', { value: plan, ...ref });
    expect(await afterCall()).toBe(1);
    expect(stored('c-old')).toMatchObject({
      validTo: NOW,
      retiredAt: NOW,
      epistemicState: 'superseded',
      forgottenAt: null,
      retractedByUser: false,
    });
    expect(stored('c-new')?.retiredAt).toBeNull();
    const facts = await recalledFacts();
    expect(facts.find((f) => f.value === 'ten kilometres in May')?.supersededAt).toBe(NOW);
    expect(facts.find((f) => f.value.startsWith('half'))?.supersededAt).toBeUndefined();
  });

  it('stays open while another fact still says it', async () => {
    claim('c-old', { value: plan, sourceRefs: ['dynamic_facts:old', 'world_facts:w3'] });
    await afterCall();
    expect(stored('c-old')?.retiredAt).toBeNull();
  });

  it('keeps when it ended if it was already closed', async () => {
    const ended = '2026-11-20T00:00:00.000Z';
    claim('c-old', { value: plan, ...ref, retiredAt: ended, validTo: ended });
    await afterCall();
    expect(stored('c-old')?.retiredAt).toBe(ended);
  });

  it('ends when the newer fact began, when that is known, and is retired by this run', async () => {
    claim('c-old', { value: plan, ...ref });
    await afterCall(true);
    expect(stored('c-old')).toMatchObject({ validTo: '2026-12-02T19:00:00.000Z', retiredAt: NOW });
  });

  it('with no sources kept, is found by what it says, and by more than the value', async () => {
    claim('c-old', { value: plan });
    claim('c-other', { value: 'holiday idea: ten kilometres in May' });
    claim('c-friend', { value: plan, subjectId: 'maya' });
    await afterCall();
    expect(stored('c-old')?.retiredAt).toBe(NOW);
    expect(stored('c-other')?.retiredAt).toBeNull();
    expect(stored('c-friend')?.retiredAt).toBeNull();
  });

  it('with no sources kept, the same word about someone else or under another label stays', async () => {
    dynamic('old', 'city', 'Lisbon');
    fs.docs.set(`${root}/dynamic_facts/old-maya`, {
      entityName: 'maya',
      key: 'favorite place',
      value: 'Lisbon',
      extractedAt: AT,
    });
    claim('c-old', { attribute: 'city', value: 'Lisbon' });
    claim('c-likes', { attribute: 'preference', value: 'Lisbon' });
    claim('c-maya', { subjectId: 'maya', attribute: 'city', value: 'Lisbon' });
    await closeInOneStore(user, [{ id: 'old' }, { id: 'old-maya' }], NOW);
    expect(stored('c-old')?.retiredAt).toBe(NOW);
    expect(stored('c-likes')?.retiredAt).toBeNull();
    expect(stored('c-maya')?.retiredAt).toBeNull();
  });

  it('a version 1 claim is closed and still readable', async () => {
    fs.docs.set(`${root}/facts/c-v1`, {
      v: 1,
      subjectId: 'self',
      attribute: 'other',
      value: plan,
      validFrom: null,
      validTo: null,
      learnedAt: AT,
      retiredAt: null,
      supersededBy: null,
      sourceEpisodeId: null,
      source: 'dynamic_facts',
      provenance: 'inferred',
      confidence: 0.8,
      sensitive: false,
      forgottenAt: null,
      lastConfirmedAt: AT,
    });
    await afterCall();
    expect(toClaim('c-v1', stored('c-v1'))).toMatchObject({
      retiredAt: NOW,
      epistemicState: 'superseded',
    });
  });

  it('the mark on the dynamic fact stands when the copy cannot be read', async () => {
    fs.failRead = `${root}/facts`;
    await expect(afterCall()).resolves.toBe(1);
    expect(fs.docs.get(`${root}/dynamic_facts/old`)?.supersededAt).toBe(NOW);
  });
});
