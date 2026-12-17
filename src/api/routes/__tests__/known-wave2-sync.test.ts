import { EventEmitter } from 'node:events';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FACT_VERSION, toClaim } from '../../../memory/facts/fact.js';
import { initialBelief } from '../../../memory/domain/belief.js';
import { buildProvenanceSpan } from '../../../memory/domain/provenance.js';

type Data = Record<string, unknown>;

const fs = vi.hoisted(() => ({
  docs: new Map<string, Data>(),
  forgottenTopics: [] as string[],
  addedTopics: [] as Array<{ userId: string; topic: string; asked?: string }>,
}));

vi.mock('../../../memory/retrieval/conversation-index.js', () => ({
  removeConversationDocument: async () => undefined,
}));
vi.mock('../../../memory/retrieval/semantic-memory-search.js', () => ({
  removeIndexedMemory: async () => undefined,
}));

vi.mock('../../../utils/firestore-utils.js', () => {
  const applyValue = (existing: unknown, val: unknown): unknown => {
    if (
      val &&
      typeof val === 'object' &&
      'elements' in (val as Record<string, unknown>) &&
      Array.isArray((val as { elements: unknown[] }).elements)
    ) {
      const prev = Array.isArray(existing) ? existing : [];
      return [...new Set([...prev, ...(val as { elements: unknown[] }).elements])];
    }
    return val;
  };
  const write = (path: string, patch: Data, merge = true) => {
    const base = merge ? { ...(fs.docs.get(path) ?? {}) } : {};
    for (const [k, v] of Object.entries(patch)) {
      base[k] = applyValue(base[k], v);
    }
    fs.docs.set(path, base);
  };
  const snap = (path: string) => ({
    id: path.split('/').pop() as string,
    exists: fs.docs.has(path),
    data: () => (fs.docs.has(path) ? { ...fs.docs.get(path) } : undefined),
    get: (k: string) => fs.docs.get(path)?.[k],
  });
  const docRef = (path: string): Data => ({
    id: path.split('/').pop(),
    path,
    collection: (name: string) => collectionRef(`${path}/${name}`),
    get: async () => snap(path),
    set: async (data: Data, opts?: { merge?: boolean }) => write(path, data, !!opts?.merge),
    update: async (patch: Data) => {
      if (!fs.docs.has(path)) throw new Error(`NOT_FOUND ${path}`);
      write(path, patch, true);
    },
  });
  const query = (path: string, filters: Array<[string, unknown]> = [], max = Infinity): Data => ({
    where: (f: string, _op: string, v: unknown) => query(path, [...filters, [f, v]], max),
    orderBy: () => query(path, filters, max),
    limit: (n: number) => query(path, filters, n),
    get: async () => {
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
        update: (r: { path: string }, patch: Data) => ops.push(() => write(r.path, patch, true)),
        set: (r: { path: string }, data: Data) => ops.push(() => write(r.path, data, false)),
        create: (r: { path: string }, data: Data) => ops.push(() => write(r.path, data, false)),
        commit: async () => ops.forEach((op) => op()),
      };
    },
    runTransaction: async <T>(fn: (tx: Data) => Promise<T>): Promise<T> =>
      fn({
        get: async (r: { path: string }) => snap(r.path),
        set: (r: { path: string }, data: Data, opts?: { merge?: boolean }) =>
          write(r.path, data, !!opts?.merge),
      }),
  };
  return { getFirestoreDb: () => db, cleanForFirestore: (d: Data) => d };
});

vi.mock('@google-cloud/firestore', () => ({
  FieldValue: {
    delete: () => undefined,
    arrayUnion: (...elements: unknown[]) => ({ elements }),
  },
}));

const profileMock = vi.hoisted(() => ({
  profile: {
    userId: 'u-wave2',
    communicationStyle: 'warm',
    preferredTopics: ['gardening', 'jazz'],
    totalConversations: 5,
  } as Record<string, unknown>,
  extractedMemories: [
    {
      id: 'prof_mem_1',
      type: 'preference',
      content: 'Enjoys morning coffee on the porch',
      confidence: 0.85,
      source: 'profile',
    },
  ],
}));

vi.mock('../../../memory/store-factory.js', () => ({
  getStore: async () => ({
    getProfile: async (uid: string) => (uid === 'u-wave2' ? profileMock.profile : null),
  }),
}));

vi.mock('../../../services/memory/learned-memories.js', () => ({
  extractLearnedMemories: async () => ({
    memories: profileMock.extractedMemories,
    patterns: [],
  }),
}));

import { createFirestoreKnownStore } from '../known-store.js';
import { firestoreMemoryControlStore } from '../../../memory/storage/memory-control-store.js';
import { correctRemembered, forgetRemembered } from '../../../memory/recall/memory-control.js';
import { handleMemoriesRoutes } from '../memories.js';

const AT = '2026-12-01T10:00:00.000Z';

function makeV2Claim(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    v: FACT_VERSION,
    subjectId: 'self',
    attribute: 'city',
    value: 'Portland',
    validFrom: AT,
    validTo: null,
    learnedAt: AT,
    retiredAt: null,
    supersededBy: null,
    sourceEpisodeId: 'ep-1',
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
      kind: 'claim',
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
    ...overrides,
  };
}

function makeMockRes() {
  const res = {
    statusCode: 200,
    headers: {} as Record<string, string>,
    body: '',
    writeHead(status: number, headers?: Record<string, string>) {
      this.statusCode = status;
      if (headers) Object.assign(this.headers, headers);
      return this;
    },
    end(chunk?: string) {
      if (chunk) this.body += chunk;
      return this;
    },
  };
  return res;
}

function makeMockReq(method: string, path: string, uid: string): IncomingMessage {
  const emitter = new EventEmitter() as IncomingMessage;
  emitter.method = method;
  emitter.url = path;
  emitter.headers = { 'x-firebase-uid': uid };
  return emitter;
}

describe('Memory Wave-2 sync, propagation, and profile-memory suppression', () => {
  const uid = 'u-wave2';
  const root = `bogle_users/${uid}`;

  beforeEach(() => {
    fs.docs.clear();
    fs.docs.set(`${root}/memory_state/forgotten`, { topics: [], generation: 0 });
  });

  it('known-store merges Wave-2 canonical facts, filters forgotten/superseded, and deduplicates against dynamic_facts', async () => {
    fs.docs.set(`${root}/dynamic_facts/df1`, {
      entityName: 'User',
      key: 'city',
      value: 'Portland',
      confidence: 0.9,
      extractedAt: AT,
    });
    // Duplicate of df1 in canonical facts -> should be deduplicated
    fs.docs.set(`${root}/facts/cf_dup`, makeV2Claim({ attribute: 'city', value: 'Portland' }));
    // Wave-2-only active fact -> should be merged in!
    fs.docs.set(
      `${root}/facts/cf_only`,
      makeV2Claim({ subjectId: 'person:maya-lin', attribute: 'role', value: 'architect' })
    );
    // Forgotten canonical fact -> must be excluded
    fs.docs.set(
      `${root}/facts/cf_forgotten`,
      makeV2Claim({ attribute: 'pet', value: 'Biscuit', forgottenAt: AT })
    );
    // Superseded canonical fact -> must be excluded
    fs.docs.set(
      `${root}/facts/cf_superseded`,
      makeV2Claim({
        attribute: 'employer',
        value: 'OldCorp',
        retiredAt: AT,
        epistemicState: 'superseded',
      })
    );

    const store = createFirestoreKnownStore();
    const facts = await store.facts(uid);

    expect(facts.map((f) => `${f.subject}|${f.detail}`)).toEqual([
      'you|city: Portland',
      'Maya Lin|role: architect',
    ]);
  });

  it('forgetRemembered propagates forgottenAt to both dynamic_facts and matching Wave-2 facts', async () => {
    fs.docs.set(`${root}/dynamic_facts/df1`, {
      entityName: 'User',
      key: 'city',
      value: 'Portland',
      confidence: 0.9,
      extractedAt: AT,
    });
    fs.docs.set(
      `${root}/facts/cf1`,
      makeV2Claim({ attribute: 'city', value: 'Portland', sourceRefs: ['dynamic_facts:df1'] })
    );

    const ok = await forgetRemembered(uid, 'df1', firestoreMemoryControlStore, new Date(AT));
    expect(ok).toBe(true);
    expect(fs.docs.get(`${root}/dynamic_facts/df1`)?.forgottenAt).toBe(AT);
    expect(fs.docs.get(`${root}/facts/cf1`)).toMatchObject({
      forgottenAt: AT,
      retractedByUser: true,
      epistemicState: 'retracted',
    });
  });

  it('correctRemembered supersedes matching Wave-2 facts and writes a valid replacement v2 claim', async () => {
    fs.docs.set(`${root}/dynamic_facts/df1`, {
      entityName: 'User',
      key: 'city',
      value: 'Portland',
      confidence: 0.9,
      extractedAt: AT,
    });
    fs.docs.set(`${root}/facts/cf1`, makeV2Claim({ attribute: 'city', value: 'Portland' }));

    const result = await correctRemembered(
      uid,
      'df1',
      'Seattle',
      firestoreMemoryControlStore,
      new Date('2026-12-02T12:00:00.000Z')
    );

    expect(result.kind).toBe('corrected');
    if (result.kind !== 'corrected') return;

    expect(fs.docs.get(`${root}/dynamic_facts/df1`)?.forgottenAt).toBe('2026-12-02T12:00:00.000Z');
    expect(fs.docs.get(`${root}/facts/cf1`)).toMatchObject({
      forgottenAt: '2026-12-02T12:00:00.000Z',
      retiredAt: '2026-12-02T12:00:00.000Z',
      supersededBy: result.fact.id,
      epistemicState: 'superseded',
    });

    const replacement = fs.docs.get(`${root}/facts/${result.fact.id}`);
    expect(replacement).toBeDefined();
    expect(replacement?.value).toBe('Seattle');
    expect(toClaim(result.fact.id, replacement)).not.toBeNull();
  });

  it('DELETE /api/cognitive/memories/:id suppresses profile-derived memories with 200 and hides them on reload', async () => {
    const delReq = makeMockReq('DELETE', '/api/cognitive/memories/prof_mem_1', uid);
    const delRes = makeMockRes();
    const handled = await handleMemoriesRoutes(
      delReq,
      delRes as unknown as ServerResponse,
      '/api/cognitive/memories/prof_mem_1',
      new URL('http://local/api/cognitive/memories/prof_mem_1')
    );

    expect(handled).toBe(true);
    expect(delRes.statusCode).toBe(200);
    expect(JSON.parse(delRes.body)).toMatchObject({
      success: true,
      memoryId: 'prof_mem_1',
      source: 'profile',
    });
    expect(fs.docs.get(`${root}/memory_state/suppressed_memories`)?.ids).toContain('prof_mem_1');

    // Subsequent GET hides the suppressed profile memory
    const getReq = makeMockReq('GET', '/api/cognitive/memories', uid);
    const getRes = makeMockRes();
    await handleMemoriesRoutes(
      getReq,
      getRes as unknown as ServerResponse,
      '/api/cognitive/memories',
      new URL('http://local/api/cognitive/memories')
    );
    const listBody = JSON.parse(getRes.body) as { memories: Array<{ id: string }> };
    expect(listBody.memories.map((m) => m.id)).not.toContain('prof_mem_1');

    // Unknown ID still returns 404
    const missReq = makeMockReq('DELETE', '/api/cognitive/memories/nonexistent_id', uid);
    const missRes = makeMockRes();
    await handleMemoriesRoutes(
      missReq,
      missRes as unknown as ServerResponse,
      '/api/cognitive/memories/nonexistent_id',
      new URL('http://local/api/cognitive/memories/nonexistent_id')
    );
    expect(missRes.statusCode).toBe(404);
  });
});
