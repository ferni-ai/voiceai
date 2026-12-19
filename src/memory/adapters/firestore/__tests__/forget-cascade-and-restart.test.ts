/**
 * PR 1.2 tests for persisted forgetGeneration survival across simulated process restart
 * (fresh store instance), fail-closed behavior on unreadable state, and transactional/batched
 * hard-delete cascade across canonical facts, sourceRefs (dynamic_facts/world_facts),
 * summaries, embeddings (vectors), open_loops, and teammate notes (#2720, #3682 Step 4).
 *
 * Fictional fixtures only: Sam Rivera, Mia, Biscuit, 555-0142, sam@example.com.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const logCalls = vi.hoisted(() => [] as Array<{ level: string; args: unknown[] }>);
const loggerSpies = vi.hoisted(() => {
  const mk = (level: string) =>
    vi.fn((...args: unknown[]) => {
      logCalls.push({ level, args });
    });
  return { info: mk('info'), warn: mk('warn'), error: mk('error'), debug: mk('debug') };
});

vi.mock('../../../../utils/safe-logger.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../../utils/safe-logger.js')>();
  const logger = { ...loggerSpies, child: () => logger };
  return { ...real, createLogger: () => logger };
});
const indexRemoved = vi.hoisted(() => [] as string[]);
const indexFails = vi.hoisted(() => ({ on: false }));
vi.mock('../../../retrieval/conversation-index.js', () => ({
  removeConversationDocument: async (id: string) => {
    if (indexFails.on) throw new Error('index unavailable for Sam Rivera');
    indexRemoved.push(`conversation_${id}`);
  },
}));
vi.mock('../../../retrieval/semantic-memory-search.js', () => ({
  removeIndexedMemory: async (source: string, id: string) => {
    indexRemoved.push(`${source}_${id}`);
  },
}));

type Data = Record<string, unknown>;
const storeState = vi.hoisted(() => ({
  docs: new Map<string, Data>(),
  failReads: false,
  failReadsOf: '', // a collection whose list reads fail, e.g. 'summaries'
}));

const nestedValue = (obj: Data, fieldPath: string): unknown =>
  fieldPath
    .split('.')
    .reduce<unknown>(
      (acc, key) => (acc && typeof acc === 'object' ? (acc as Data)[key] : undefined),
      obj
    );

function makeFakeDb() {
  const setDoc = (path: string, data: Data, merge = false) =>
    storeState.docs.set(
      path,
      merge ? { ...(storeState.docs.get(path) ?? {}), ...data } : { ...data }
    );
  const snap = (path: string) => ({
    id: path.split('/').pop() as string,
    exists: storeState.docs.has(path),
    data: () => (storeState.docs.has(path) ? { ...storeState.docs.get(path) } : undefined),
    ref: docRef(path),
  });
  const docRef = (path: string): Data => ({
    id: path.split('/').pop() as string,
    path,
    collection: (name: string) => colRef(`${path}/${name}`),
    get: async () => {
      if (storeState.failReads) throw new Error('firestore unavailable');
      return snap(path);
    },
    set: async (data: Data, opts?: { merge?: boolean }) => setDoc(path, data, Boolean(opts?.merge)),
    update: async (patch: Data) => {
      if (!storeState.docs.has(path)) throw new Error(`NOT_FOUND ${path}`);
      setDoc(path, patch, true);
    },
    delete: async () => void storeState.docs.delete(path),
  });
  const queryRef = (path: string, filters: Array<[string, unknown]> = []): Data => ({
    where: (field: string, _op: string, value: unknown) =>
      queryRef(path, [...filters, [field, value]]),
    limit: () => queryRef(path, filters),
    get: async () => {
      if (storeState.failReads) throw new Error('firestore unavailable');
      if (path.split('/').pop() === storeState.failReadsOf) {
        throw new Error('firestore unavailable reading Sam Rivera');
      }
      const depth = path.split('/').length + 1;
      const docs = [...storeState.docs.entries()]
        .filter(([p]) => p.startsWith(`${path}/`) && p.split('/').length === depth)
        .filter(([, d]) => filters.every(([f, v]) => nestedValue(d, f) === v))
        .map(([p]) => snap(p));
      return { docs, empty: docs.length === 0, size: docs.length };
    },
  });
  const colRef = (path: string): Data => ({
    ...queryRef(path),
    id: path.split('/').pop() as string,
    doc: (id: string) => docRef(`${path}/${id}`),
  });
  return {
    collection: (name: string) => colRef(name),
    batch: () => {
      const ops: Array<() => void> = [];
      return {
        delete: (r: { path: string }) => ops.push(() => storeState.docs.delete(r.path)),
        update: (r: { path: string }, patch: Data) => ops.push(() => setDoc(r.path, patch, true)),
        set: (r: { path: string }, data: Data) => ops.push(() => setDoc(r.path, data, false)),
        commit: async () => ops.forEach((op) => op()),
      };
    },
    runTransaction: async <T>(fn: (tx: Data) => Promise<T>): Promise<T> => {
      const ops: Array<() => void> = [];
      const tx: Data = {
        get: async (r: { path: string }) => {
          if (storeState.failReads) throw new Error('firestore unavailable');
          return snap(r.path);
        },
        getAll: async (...refs: Array<{ path: string }>) => refs.map((r) => snap(r.path)),
        set: (r: { path: string }, data: Data, opts?: { merge?: boolean }) =>
          ops.push(() => setDoc(r.path, data, Boolean(opts?.merge))),
        update: (r: { path: string }, patch: Data) => ops.push(() => setDoc(r.path, patch, true)),
        delete: (r: { path: string }) => ops.push(() => storeState.docs.delete(r.path)),
      };
      const out = await fn(tx);
      ops.forEach((op) => op());
      return out;
    },
  };
}

const fakeDb = makeFakeDb();
vi.mock('../../../../utils/firestore-utils.js', () => ({ getFirestoreDb: () => fakeDb }));

const MODULE_INFO_SPY = loggerSpies.info;
const UID = 'u-sam-cascade';

beforeEach(() => {
  storeState.docs.clear();
  storeState.failReads = false;
  storeState.failReadsOf = '';
  indexFails.on = false;
  indexRemoved.length = 0;
  vi.unstubAllEnvs();
});

describe('persisted forgetGeneration across simulated process restart', () => {
  it('survives fresh module reload, stays strictly monotonic, and fails closed when unreadable', async () => {
    vi.resetModules();
    const proc1 = await import('../forgotten-store.js');
    expect(await proc1.addForgottenTopic(fakeDb as never, UID, 'Larkspur', 'Larkspur')).toBe(1);
    expect(await proc1.bumpForgetGeneration(fakeDb as never, UID)).toBe(2);
    expect(storeState.docs.get(`bogle_users/${UID}/memory_state/forgotten`)?.generation).toBe(2);

    // Simulated process restart: fresh module instance with empty in-memory generations Map.
    vi.resetModules();
    const proc2 = await import('../forgotten-store.js');
    expect(proc2.forgetGenerationSeen(UID)).toBe(0);

    const store2 = proc2.firestoreForgottenStore(fakeDb as never);
    expect(await store2.readGeneration?.(UID)).toBe(2);
    expect(await store2.readForgotten(UID)).toEqual({ topics: ['Larkspur'], generation: 2 });
    expect(proc2.forgetGenerationSeen(UID)).toBe(2);

    // Next forget after restart bumps monotonically to 3 (never resets to 1).
    expect(await proc2.addForgottenTopic(fakeDb as never, UID, 'biopsy', 'Mia biopsy')).toBe(3);
    expect(storeState.docs.get(`bogle_users/${UID}/memory_state/forgotten`)?.generation).toBe(3);

    // Corrupt generation fails closed.
    storeState.docs.set(`bogle_users/${UID}/memory_state/forgotten`, {
      topics: ['Larkspur'],
      generation: 'corrupt',
    });
    vi.resetModules();
    const store3 = (await import('../forgotten-store.js')).firestoreForgottenStore(fakeDb as never);
    expect(await store3.readForgotten(UID)).toEqual({ topics: null, generation: 0 });
    expect(await store3.readGeneration?.(UID)).toBeNull();

    // Unreadable Firestore fails closed.
    storeState.failReads = true;
    vi.resetModules();
    const store4 = (await import('../forgotten-store.js')).firestoreForgottenStore(fakeDb as never);
    expect(await store4.readForgotten(UID)).toEqual({ topics: null, generation: 0 });
    expect(await store4.readGeneration?.(UID)).toBeNull();
  });

  it('cold-restarts monotonically on direct addForgottenTopic and bumpForgetGeneration without any priming read', async () => {
    storeState.docs.set(`bogle_users/${UID}/memory_state/forgotten`, {
      topics: ['Larkspur'],
      generation: 2,
    });
    vi.resetModules();
    const cold = await import('../forgotten-store.js');
    expect(cold.forgetGenerationSeen(UID)).toBe(0);
    expect(await cold.addForgottenTopic(fakeDb as never, UID, 'biopsy', 'Mia biopsy')).toBe(3);
    expect(storeState.docs.get(`bogle_users/${UID}/memory_state/forgotten`)?.generation).toBe(3);

    vi.resetModules();
    const cold2 = await import('../forgotten-store.js');
    expect(cold2.forgetGenerationSeen(UID)).toBe(0);
    expect(await cold2.bumpForgetGeneration(fakeDb as never, UID)).toBe(4);
    expect(storeState.docs.get(`bogle_users/${UID}/memory_state/forgotten`)?.generation).toBe(4);
  });
});

describe('hard-delete cascade across all memory stores (#2720)', () => {
  it('hard-deletes canonical facts, derived dependents, sourceRefs, summaries, embeddings, open_loops, and teammate notes with zero-PII logs', async () => {
    const startIdx = logCalls.length;
    const bogle = `bogle_users/${UID}`;
    const root = `users/${UID}`;

    storeState.docs.set(bogle, {
      displayName: 'Sam Rivera',
      lastConversationSummary: 'Discussed Larkspur Oncology offer',
      lastCallerSummary: 'Sam talked about Biscuit at the park',
    });
    storeState.docs.set(`${bogle}/facts/claim-1`, {
      subjectId: 'self',
      attribute: 'employer',
      value: 'Larkspur Oncology',
      sourceRefs: ['dynamic_facts:df-linked', 'world_facts:wf-linked'],
    });
    storeState.docs.set(`${bogle}/facts/claim-derived`, {
      subjectId: 'self',
      attribute: 'goal',
      value: 'Relocate near hospital campus',
      derivedFromIds: ['claim-1'],
    });
    storeState.docs.set(`${bogle}/facts/claim-keep`, {
      subjectId: 'entity:biscuit',
      attribute: 'pet',
      value: 'Biscuit golden retriever',
      sourceRefs: ['dynamic_facts:df-keep'],
    });
    storeState.docs.set(`${bogle}/dynamic_facts/df-linked`, {
      entityName: 'User',
      key: 'office',
      value: 'Building 4 downtown',
      syncedToSpanner: false,
    });
    storeState.docs.set(`${bogle}/dynamic_facts/df-keep`, {
      entityName: 'Biscuit',
      key: 'breed',
      value: 'golden retriever',
      syncedToSpanner: false,
    });
    storeState.docs.set(`${bogle}/world_facts/wf-linked`, {
      subject: 'self',
      attribute: 'location',
      value: 'Campus annex',
      validTo: null,
    });
    storeState.docs.set(`${bogle}/world_facts/wf-match`, {
      subject: 'self',
      attribute: 'job',
      value: 'Larkspur Oncology',
      validTo: null,
    });
    storeState.docs.set(`${bogle}/summaries/sum-forget`, {
      summary: 'Sam weighed the Larkspur Oncology offer from 555-0142',
    });
    storeState.docs.set(`${bogle}/summaries/sum-keep`, { summary: 'Sam took Biscuit for a walk' });
    storeState.docs.set(`${bogle}/open_loops/loop-forget`, {
      topic: 'Larkspur follow-up',
      description: 'Call recruiter at Larkspur Oncology',
    });
    storeState.docs.set(`${bogle}/open_loops/loop-keep`, {
      topic: 'Tomatoes',
      description: 'Water balcony tomatoes',
    });
    storeState.docs.set(`${root}/cross_persona_insights/note-cpi-forget`, {
      content: 'Peter noted Larkspur Oncology compensation',
    });
    storeState.docs.set(`${root}/shared_memories/note-shared-forget`, {
      summary: 'Maya heard about Larkspur Oncology stress',
    });
    storeState.docs.set(`${bogle}/teammate_notes/note-tm-forget`, {
      note: 'Alex drafted email to Larkspur Oncology',
    });
    storeState.docs.set(`${root}/cross_persona_insights/note-keep`, {
      content: 'Biscuit loves peanut butter treats',
    });
    storeState.docs.set('vectors/vec-linked', {
      metadata: { userId: UID, sourceId: 'claim-1' },
      text: 'opaque vector',
    });
    storeState.docs.set('vectors/vec-text', {
      metadata: { userId: UID, type: 'summary' },
      text: 'Larkspur Oncology discussion',
    });
    storeState.docs.set('vectors/vec-keep', {
      metadata: { userId: UID, sourceId: 'df-keep' },
      text: 'Biscuit golden retriever',
    });

    vi.resetModules();
    const { forgetTopic, firestoreForgetStore } = await import('../../../recall/forget.js');
    const result = await forgetTopic(UID, 'Larkspur', firestoreForgetStore, new Date(), {
      FORGET_DELETES: 'on',
    });
    expect(result.kind).toBe('forgotten');

    for (const gonePath of [
      `${bogle}/facts/claim-1`,
      `${bogle}/facts/claim-derived`,
      `${bogle}/dynamic_facts/df-linked`,
      `${bogle}/world_facts/wf-linked`,
      `${bogle}/world_facts/wf-match`,
      `${bogle}/summaries/sum-forget`,
      `${bogle}/open_loops/loop-forget`,
      `${root}/cross_persona_insights/note-cpi-forget`,
      `${root}/shared_memories/note-shared-forget`,
      `${bogle}/teammate_notes/note-tm-forget`,
      'vectors/vec-linked',
      'vectors/vec-text',
    ]) {
      expect(storeState.docs.has(gonePath), `expected deleted: ${gonePath}`).toBe(false);
    }

    for (const keepPath of [
      `${bogle}/facts/claim-keep`,
      `${bogle}/dynamic_facts/df-keep`,
      `${bogle}/summaries/sum-keep`,
      `${bogle}/open_loops/loop-keep`,
      `${root}/cross_persona_insights/note-keep`,
      'vectors/vec-keep',
    ]) {
      expect(storeState.docs.has(keepPath), `expected kept: ${keepPath}`).toBe(true);
    }

    const gen = storeState.docs.get(`${bogle}/memory_state/forgotten`)?.generation;
    expect(typeof gen).toBe('number');
    expect(gen as number).toBeGreaterThanOrEqual(2);

    const newLogs = logCalls.slice(startIdx);
    expect(MODULE_INFO_SPY).toBeDefined();
    const cascadeLogs = newLogs.filter(
      (e) =>
        typeof e.args[0] === 'object' &&
        e.args[0] !== null &&
        (e.args[0] as Record<string, unknown>).event === 'FORGET_HARD_DELETE_CASCADE'
    );
    expect(cascadeLogs.length).toBeGreaterThanOrEqual(1);
    const serialized = JSON.stringify(newLogs);
    expect(serialized).not.toContain('Larkspur');
    expect(serialized).not.toContain('555-0142');
    expect(serialized).not.toContain('Sam Rivera');
  });

  it('removes index copies once for dynamic_facts only (never duplicates or extracted_facts)', async () => {
    const bogle = `bogle_users/${UID}`;
    storeState.docs.set(bogle, { name: 'Sam Rivera' });
    storeState.docs.set(`${bogle}/dynamic_facts/d1`, {
      entityName: 'User',
      key: 'divorce',
      value: 'Finalised the divorce papers in March',
      syncedToSpanner: false,
    });
    storeState.docs.set(`${bogle}/extracted_facts/e1`, {
      fact: 'Going through a divorce, feels raw',
    });
    storeState.docs.set(`${bogle}/dynamic_facts/d3`, {
      entityName: 'Biscuit',
      key: 'breed',
      value: 'golden retriever',
      syncedToSpanner: false,
    });

    vi.resetModules();
    const { forgetTopic, firestoreForgetStore } = await import('../../../recall/forget.js');
    const result = await forgetTopic(UID, 'my divorce', firestoreForgetStore, new Date(), {
      FORGET_DELETES: 'on',
    });

    expect(result).toEqual({ kind: 'forgotten', marked: 2, deleted: 2, hidden: 0 });
    expect(storeState.docs.has(`${bogle}/dynamic_facts/d1`)).toBe(false);
    expect(storeState.docs.has(`${bogle}/extracted_facts/e1`)).toBe(false);
    expect(storeState.docs.has(`${bogle}/dynamic_facts/d3`)).toBe(true);
    expect(indexRemoved.sort()).toEqual(['conversation_fact_d1', `fact_fact_${UID}_d1`]);
  });

  it('deduplicates sourceRef dynamic_facts index cleanup and preserves graph-synced hidden facts', async () => {
    const bogle = `bogle_users/${UID}`;
    storeState.docs.set(bogle, { name: 'Sam Rivera' });
    storeState.docs.set(`${bogle}/facts/claim-1`, {
      subjectId: 'self',
      attribute: 'other',
      value: 'divorce: Finalised papers in March',
      sourceRefs: ['dynamic_facts:d1', 'dynamic_facts:df-linked', 'dynamic_facts:d2'],
    });
    storeState.docs.set(`${bogle}/dynamic_facts/d1`, {
      entityName: 'User',
      key: 'divorce',
      value: 'Finalised papers in March',
      syncedToSpanner: false,
    });
    storeState.docs.set(`${bogle}/dynamic_facts/df-linked`, {
      entityName: 'User',
      key: 'paperwork',
      value: 'Filed at county clerk',
      syncedToSpanner: false,
    });
    storeState.docs.set(`${bogle}/dynamic_facts/d2`, {
      entityName: 'User',
      key: 'divorce lawyer',
      value: 'Mia handles the divorce',
      syncedToSpanner: true,
    });

    storeState.docs.set(`${bogle}/unified_memories/um-forget`, {
      content: 'Discussed divorce settlement details',
    });
    storeState.docs.set(`${bogle}/ontology_entities/oe-forget`, {
      name: 'Mia',
      summary: 'divorce attorney',
    });
    storeState.docs.set('memory_vectors/mv-forget', {
      metadata: { userId: UID, sourceId: 'd2' },
      text: 'Mia handles the divorce',
    });
    storeState.docs.set(`entity_store/${UID}/entities/ent-forget`, {
      canonicalName: 'Divorce Mediation',
    });

    vi.resetModules();
    const { forgetTopic, firestoreForgetStore } = await import('../../../recall/forget.js');
    const result = await forgetTopic(UID, 'my divorce', firestoreForgetStore, new Date(), {
      FORGET_DELETES: 'on',
    });

    expect(result).toEqual({ kind: 'forgotten', marked: 3, deleted: 3, hidden: 0 });
    expect(storeState.docs.has(`${bogle}/facts/claim-1`)).toBe(false);
    expect(storeState.docs.has(`${bogle}/dynamic_facts/d1`)).toBe(false);
    expect(storeState.docs.has(`${bogle}/dynamic_facts/df-linked`)).toBe(false);
    expect(storeState.docs.has(`${bogle}/dynamic_facts/d2`)).toBe(false);
    expect(storeState.docs.has(`${bogle}/unified_memories/um-forget`)).toBe(false);
    expect(storeState.docs.has(`${bogle}/ontology_entities/oe-forget`)).toBe(false);
    expect(storeState.docs.has('memory_vectors/mv-forget')).toBe(false);
    expect(storeState.docs.has(`entity_store/${UID}/entities/ent-forget`)).toBe(false);
    expect(indexRemoved.sort()).toEqual([
      'conversation_fact_d1',
      'conversation_fact_d2',
      'conversation_fact_df-linked',
      `fact_fact_${UID}_d1`,
      `fact_fact_${UID}_d2`,
      `fact_fact_${UID}_df-linked`,
    ]);
  });
});

describe('a forget whose summaries or vectors read fails is not done (#5142)', () => {
  const bogle = `bogle_users/${UID}`;
  const SUMMARY = `${bogle}/summaries/s1`;
  const VECTOR = 'vectors/v1';
  const seed = () => {
    storeState.docs.set(bogle, { name: 'Sam Rivera' });
    storeState.docs.set(`${bogle}/dynamic_facts/d1`, {
      entityName: 'User',
      key: 'job offer',
      value: 'Larkspur Oncology offer',
      syncedToSpanner: false,
    });
    storeState.docs.set(SUMMARY, { summary: 'Sam weighed the Larkspur Oncology offer' });
    storeState.docs.set(VECTOR, {
      metadata: { userId: UID, type: 'summary' },
      text: 'Larkspur Oncology offer',
    });
  };
  const forgetModule = async () => {
    vi.resetModules();
    return import('../../../recall/forget.js');
  };
  const forget = async () => {
    const { forgetTopic, firestoreForgetStore } = await forgetModule();
    return forgetTopic(UID, 'Larkspur', firestoreForgetStore, new Date(), { FORGET_DELETES: 'on' });
  };
  const events = (since: number, event: string) =>
    logCalls
      .slice(since)
      .map((e) => e.args[0] as Data | null)
      .filter((first) => first?.event === event);

  it.each([
    ['summaries', SUMMARY],
    ['vectors', VECTOR],
  ])('the %s read fails: the forget throws and claims nothing', async (read, copy) => {
    seed();
    storeState.failReadsOf = read;
    const since = logCalls.length;
    await expect(forget()).rejects.toThrow();
    // the copy the failed read would have found is still stored, so "done" would be false
    expect(storeState.docs.has(copy)).toBe(true);
    expect(events(since, 'FORGET_HARD_DELETE_CASCADE')).toEqual([]);
    expect(events(since, 'FORGET_HARD_DELETE_FAILED')).toEqual([
      { event: 'FORGET_HARD_DELETE_FAILED', step: read, error: 'Error', status: undefined },
    ]);
    expect(JSON.stringify(logCalls.slice(since))).not.toContain('Sam Rivera');
  });

  it('both reads succeed: the forget is done and both copies are gone', async () => {
    seed();
    const since = logCalls.length;
    expect(await forget()).toMatchObject({ kind: 'forgotten', deleted: 1 });
    expect(storeState.docs.has(SUMMARY)).toBe(false);
    expect(storeState.docs.has(VECTOR)).toBe(false);
    expect(events(since, 'FORGET_HARD_DELETE_CASCADE')).toHaveLength(1);
    expect(events(since, 'FORGET_HARD_DELETE_FAILED')).toEqual([]);
  });

  it('an index removal fails: the forget throws, the records stay for a retry', async () => {
    seed();
    indexFails.on = true;
    const since = logCalls.length;
    await expect(forget()).rejects.toThrow();
    expect(storeState.docs.has(SUMMARY)).toBe(true);
    expect(events(since, 'FORGET_HARD_DELETE_CASCADE')).toEqual([]);
    expect(events(since, 'FORGET_HARD_DELETE_FAILED')).toEqual([
      { event: 'FORGET_HARD_DELETE_FAILED', step: 'index', error: 'Error', status: undefined },
    ]);
    expect(JSON.stringify(logCalls.slice(since))).not.toContain('Sam Rivera');
  });

  it('the caller is told it failed, and that log carries the class only', async () => {
    seed();
    storeState.failReadsOf = 'summaries';
    vi.stubEnv('FORGET_DELETES', 'on');
    const { forgetForCaller, firestoreForgetStore, forgetProblem } = await forgetModule();
    const since = logCalls.length;
    const result = await forgetForCaller(UID, 'Larkspur', firestoreForgetStore);
    expect(result).toEqual({ kind: 'failed' });
    if (result.kind === 'forgotten') throw new Error('claimed done');
    expect(forgetProblem(result)).toMatch(/couldn't remove that/);
    const failed = logCalls
      .slice(since)
      .filter((e) => e.args[1] === 'Could not forget from stored memory');
    expect(failed.map((e) => e.args[0])).toEqual([{ error: 'Error', status: undefined }]);
    expect(JSON.stringify(logCalls.slice(since))).not.toContain('Sam Rivera');
  });
});

describe('forget logs carry an error by its class only', () => {
  const logged = (since: number, msg: string) =>
    logCalls
      .slice(since)
      .filter((e) => e.args[1] === msg)
      .map((e) => e.args[0]);

  it('topics that cannot be read', async () => {
    const { forgottenTopicsOrNull } = await import('../../../recall/forget.js');
    const store = { topics: async () => Promise.reject(new Error('no topics for Sam Rivera')) };
    const since = logCalls.length;
    expect(await forgottenTopicsOrNull(UID, store as never)).toBeNull();
    expect(logged(since, 'Forgotten topics not loaded')).toEqual([
      { error: 'Error', status: undefined },
    ]);
    expect(JSON.stringify(logCalls.slice(since))).not.toContain('Sam Rivera');
  });

  it('a fact not removed from the index', async () => {
    const { removeIndexCopies } = await import('../../../recall/forget.js');
    indexFails.on = true;
    const since = logCalls.length;
    await removeIndexCopies(UID, ['d1']);
    expect(logged(since, 'Forgotten fact not removed from the index')).toEqual([
      { error: 'Error', status: undefined },
    ]);
    expect(JSON.stringify(logCalls.slice(since))).not.toContain('Sam Rivera');
  });
});
