/**
 * MEMORY_VOICE_EDIT: a spoken correction is read back when it lands, and one that quotes
 * no saved fact exactly names the saved facts it may mean, changing nothing until the
 * model quotes one exactly. The live updateMemory tool against the call-start recall's
 * own reader over one fake database (the setup is memory-tools-honest.test.ts's).
 * Every name and fact here is made up.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// A Firestore holding documents by path: create, get, update, batches, and (unordered)
// collection reads, which is all the remember write, the update and recall use.
const fs = vi.hoisted(() => {
  const docs = new Map<string, Record<string, unknown>>();
  // Runs as a collection read starts (the race tests apply the next caller's flags there)
  const hooks: { onRead?: () => void } = {};
  const depth = (p: string) => p.split('/').length;
  const apply = (path: string, data: Record<string, unknown>) => {
    const next = { ...docs.get(path) };
    // FieldValue.delete() and other sentinels: the field goes
    for (const [k, v] of Object.entries(data)) {
      if (v && typeof v === 'object' && v.constructor?.name !== 'Object') delete next[k];
      else next[k] = v;
    }
    docs.set(path, next);
  };
  const ref = (path: string): Record<string, unknown> => ({
    id: path.split('/').pop(),
    path,
    get: async () => ({ exists: docs.has(path), data: () => docs.get(path) }),
    collection: (name: string) => col(`${path}/${name}`),
    create: async (data: Record<string, unknown>) => {
      if (docs.has(path)) throw Object.assign(new Error('already exists'), { code: 6 });
      docs.set(path, data);
    },
    set: async (data: Record<string, unknown>) => docs.set(path, data),
    update: async (data: Record<string, unknown>) => apply(path, data),
  });
  const col = (path: string) => {
    const eq: Array<[string, unknown]> = []; // where(field, '==', value), as the copies read uses
    const rows = () =>
      [...docs.keys()].filter(
        (p) =>
          p.startsWith(`${path}/`) &&
          depth(p) === depth(path) + 1 &&
          eq.every(([f, v]) => docs.get(p)?.[f] === v)
      );
    const q: Record<string, unknown> = {
      orderBy: () => q,
      where: (field: string, _op: string, value: unknown) => {
        eq.push([field, value]);
        return q;
      },
      limit: () => q,
      get: async () => {
        hooks.onRead?.();
        const paths = rows();
        const found = paths.map((p) => ({ id: p.split('/').pop(), data: () => docs.get(p) }));
        return { empty: paths.length === 0, docs: found };
      },
      doc: (id: string) => ref(`${path}/${id}`),
    };
    return q;
  };
  const batch = () => {
    const ops: Array<() => void> = [];
    return {
      update: (r: { path: string }, data: Record<string, unknown>) =>
        ops.push(() => apply(r.path, data)),
      create: (r: { path: string }, data: Record<string, unknown>) =>
        ops.push(() => docs.set(r.path, data)),
      commit: async () => ops.forEach((op) => op()),
    };
  };
  return { docs, hooks, db: { collection: (name: string) => col(name), batch } };
});
// A memory hold (minor care, crisis) that tests can set mid-call, from a read hook
const hold = vi.hoisted(() => ({ on: false }));
vi.mock('../../../../utils/minor-care.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../../utils/minor-care.js')>();
  return {
    ...real,
    writeHeld: (...a: Parameters<typeof real.writeHeld>) => hold.on || real.writeHeld(...a),
  };
});
vi.mock('../../../../utils/firestore-utils.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../utils/firestore-utils.js')>()),
  getFirestoreDb: () => fs.db,
}));
const memories = vi.hoisted(() => ({
  write: vi.fn(async () => ({ success: true, memoryId: 'mem_1' })),
  search: vi.fn(async (): Promise<string | null> => null),
  recordFeedback: vi.fn(),
}));
vi.mock('../../../../services/unified-memory-service.js', () => ({
  getUnifiedMemoryService: () => memories,
}));
// The secret check's model clears every fact here (remember-secret-check.test.ts)
vi.mock('../../../../config/gemini-config.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../config/gemini-config.js')>()),
  getGeminiClient: async () => ({
    models: { generateContent: async () => ({ text: '{"secret":false}' }) },
  }),
}));
// A forgotten fact's copies leave the search indexes; there are none here
vi.mock('../../../../memory/retrieval/conversation-index.js', () => ({
  removeConversationDocument: async () => undefined,
}));
vi.mock('../../../../memory/retrieval/semantic-memory-search.js', () => ({
  removeIndexedMemory: async () => undefined,
}));

import '../../../../agents/remembered-fact-store-register.js';
import { firestoreRecallStore } from '../../../../agents/multi-agent/recall-firestore-store.js';
import { loadRecallSnapshot } from '../../../../memory/recall/session-recall.js';
import { updateMemoryDef } from '../tools.js';
import { AMBIGUOUS, NO_MATCH, UPDATED } from '../honest-memory.js';

let uid = 'u-voice-edit-0';
let n = 0;

const extracted = (entityName: string, key: string, value: string) =>
  fs.docs.set(
    `bogle_users/${uid}/dynamic_facts/x_${entityName}_${key}_${value}`.replace(/\s/g, '_'),
    {
      entityName,
      key,
      value,
      confidence: 0.9,
      extractedAt: '2026-10-01T00:00:00.000Z',
      source: 'deep_extraction',
    }
  );

/** What the next call's recall holds, as entity|key|value. */
async function liveFacts(): Promise<string[]> {
  const snap = await loadRecallSnapshot(firestoreRecallStore, uid);
  return snap.facts.map((f) => `${f.entity}|${f.key}|${f.value}`).sort();
}

const update = async (originalFact: string, updatedFact: string) => {
  const tool = updateMemoryDef.create({ agentId: 'ferni' } as never) as unknown as {
    execute: (a: Record<string, unknown>, o: unknown) => Promise<string>;
  };
  const userData = { userId: uid };
  return tool.execute({ originalFact, updatedFact, reason: 'correction' }, { ctx: { userData } });
};

const SEEDS: Array<[string, string, string]> = [
  ['Diana', 'relation', 'sister'],
  ['user', 'job', 'nurse'],
  ['Rex', 'species', 'dog'],
];

beforeEach(() => {
  uid = `u-voice-edit-${++n}`;
  vi.stubEnv('MEMORY_TOOLS_HONEST', 'on');
  SEEDS.forEach((s) => extracted(...s));
});
afterEach(() => {
  hold.on = false;
  fs.hooks.onRead = undefined;
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  fs.docs.clear();
});

describe('MEMORY_VOICE_EDIT on', () => {
  beforeEach(() => vi.stubEnv('MEMORY_VOICE_EDIT', 'on'));

  it('a hold set before the call: not updated, nothing changed, no fact named', async () => {
    hold.on = true;
    const before = new Map(fs.docs);
    for (const quote of ['Diana: relation = sister', 'my sister Diana']) {
      const reply = await update(quote, "the user's sister is named Dana");
      expect(reply).not.toContain('Dana');
      expect(reply).not.toContain('Diana');
    }
    expect(fs.docs).toEqual(before);
  });

  it('a hold set while the facts are read: no read-back of the new detail', async () => {
    fs.hooks.onRead = () => {
      hold.on = true;
    };
    const reply = await update('Diana: relation = sister', "the user's sister is named Dana");
    expect(reply).toBe(UPDATED); // the flag-off reply: no new detail read back
  });

  it('a hold set while the facts are read: a paraphrase names no saved fact', async () => {
    fs.hooks.onRead = () => {
      hold.on = true;
    };
    const reply = await update('my sister Diana', "the user's sister is named Dana");
    expect(reply).not.toContain('Diana: relation = sister');
    expect(reply).not.toContain('Saved memories it may mean');
  });

  it('a correction that lands is read back, and the next call recalls only the new detail', async () => {
    const reply = await update('Diana: relation = sister', "the user's sister is named Dana");
    expect(reply).toContain(`Updated for next time: "the user's sister is named Dana".`);
    expect(reply).toContain('Say the new detail back to them');
    expect(await liveFacts()).toEqual([
      'Rex|species|dog',
      "user|asked_to_remember|the user's sister is named Dana",
      'user|job|nurse',
    ]);
  });

  it('a paraphrase changes nothing and names the saved fact it may mean, not the others', async () => {
    const before = new Map(fs.docs);
    const reply = await update('my sister Diana', "the user's sister is named Dana");
    expect(reply).toContain('nothing was changed yet');
    expect(reply).toContain('"Diana: relation = sister"');
    expect(reply).not.toContain('nurse');
    expect(reply).not.toContain('Rex');
    expect(reply).toContain('Never pick one yourself');
    expect(fs.docs).toEqual(before);
  });

  it('the named line, quoted back on the retry, replaces that fact and only it', async () => {
    const miss = await update('my sister Diana', "the user's sister is named Dana");
    const line = /"(Diana: [^"]+)"/.exec(miss)?.[1] ?? '';
    expect(await update(line, "the user's sister is named Dana")).toContain(
      'Updated for next time'
    );
    expect(await liveFacts()).not.toContain('Diana|relation|sister');
    expect(await liveFacts()).toContain('user|job|nurse');
  });

  it('no quote at all: the facts the new detail shares words with', async () => {
    const reply = await update('', 'the user now works as a teacher, not a nurse');
    expect(reply).toContain('"them: job = nurse"');
  });

  it('two facts read exactly as quoted: each named, nothing changed', async () => {
    extracted('Dana', 'lives_in', 'Denver');
    extracted('user', 'lives_in', 'Denver');
    const before = new Map(fs.docs);
    const reply = await update('Denver', 'Boston');
    expect(reply).toContain('More than one saved memory');
    expect(reply).toContain('"Dana: lives in = Denver"');
    expect(reply).toContain('"them: lives in = Denver"');
    expect(fs.docs).toEqual(before);
  });

  it('nothing shares a word with it: the honest miss, as with the flag off', async () => {
    expect(await update('likes jazz', 'likes opera')).toBe(NO_MATCH);
  });
});

describe('MEMORY_VOICE_EDIT off (the default): replies exactly as before', () => {
  it('a correction that lands', async () => {
    expect(await update('Diana: relation = sister', "the user's sister is named Dana")).toBe(
      UPDATED
    );
  });

  it('a paraphrase', async () => {
    expect(await update('my sister Diana', "the user's sister is named Dana")).toBe(NO_MATCH);
  });

  it('two facts read exactly as quoted', async () => {
    extracted('Dana', 'lives_in', 'Denver');
    extracted('user', 'lives_in', 'Denver');
    expect(await update('Denver', 'Boston')).toBe(AMBIGUOUS);
  });
});
