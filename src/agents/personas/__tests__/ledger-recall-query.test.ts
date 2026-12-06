import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A small Firestore for persona_told with the query semantics recall relies on: equality
 * `where`, one `orderBy`, `limit`, `startAfter(doc)`. It records each read's query shape and
 * counts refused reads, and can refuse filtered queries the way Firestore does while a
 * composite index is missing.
 */
const fake = vi.hoisted(() => {
  type Row = Record<string, unknown>;
  const state = {
    rows: [] as Row[],
    gets: 0,
    refused: 0,
    reads: [] as string[],
    missingIndex: false,
    failCode: 0,
  };
  interface Spec {
    user?: string;
    where?: [string, unknown];
    order?: [string, 'asc' | 'desc'];
    limit?: number;
    after?: Row;
  }
  const query = (spec: Spec) => ({
    where: (field: string, op: string, value: unknown) => {
      if (op !== '==') throw new Error(`fake supports == only, got ${op}`);
      return query({ ...spec, where: [field, value] });
    },
    orderBy: (field: string, dir: 'asc' | 'desc' = 'asc') =>
      query({ ...spec, order: [field, dir] }),
    limit: (n: number) => query({ ...spec, limit: n }),
    startAfter: (doc: { data: () => Row }) => query({ ...spec, after: doc.data() }),
    get: async () => {
      state.gets += 1;
      state.reads.push(
        `${spec.where ? `where ${spec.where[0]} == ${String(spec.where[1])}, ` : ''}` +
          `orderBy ${spec.order?.join(' ')}, limit ${spec.limit}`
      );
      if (state.missingIndex && spec.where && spec.order) {
        state.refused += 1;
        throw Object.assign(new Error('9 FAILED_PRECONDITION: The query requires an index.'), {
          code: 9,
        });
      }
      if (state.failCode)
        throw Object.assign(new Error(`${state.failCode} UNAVAILABLE`), { code: state.failCode });
      // A row's `user` is the bogle_users doc it lives under (u1 unless a row says otherwise).
      let rows = state.rows.filter(
        (r) => (r.user ?? 'u1') === spec.user && (!spec.where || r[spec.where[0]] === spec.where[1])
      );
      if (spec.order) {
        const [field, dir] = spec.order;
        rows = [...rows].sort(
          (a, b) => String(a[field]).localeCompare(String(b[field])) * (dir === 'desc' ? -1 : 1)
        );
      }
      if (spec.after) rows = rows.slice(rows.indexOf(spec.after) + 1);
      if (spec.limit !== undefined) rows = rows.slice(0, spec.limit);
      return { docs: rows.map((r) => ({ data: () => r })) };
    },
  });
  const db = {
    collection: (name: string) => {
      if (name !== 'bogle_users') throw new Error(`fake holds bogle_users only, got ${name}`);
      return { doc: (user: string) => ({ collection: () => query({ user }) }) };
    },
  };
  return { state, db };
});
vi.mock('../../../utils/firestore-utils.js', () => ({ getFirestoreDb: () => fake.db }));

import { firestoreLedgerStore } from '../life-ledger.js';

/** saidAt `minutesAgo` minutes before a fixed time, so newer facts sort first. */
const at = (minutesAgo: number) =>
  new Date(Date.UTC(2026, 10, 20, 12, 0) - minutesAgo * 60_000).toISOString();
const fact = (
  personaId: string,
  n: number,
  minutesAgo: number,
  extra: Record<string, unknown> = {}
) => ({
  personaId,
  fact: `${personaId} fact ${n}`,
  saidAt: at(minutesAgo),
  ...extra,
});
const recall = async (limit: number, userId = 'u1') =>
  (await firestoreLedgerStore.recent(userId, 'ferni', limit)).map((f) => f.fact);

beforeEach(() => {
  fake.state.rows = [];
  fake.state.gets = 0;
  fake.state.refused = 0;
  fake.state.reads = [];
  fake.state.missingIndex = false;
  fake.state.failCode = 0;
});

afterEach(() => {
  vi.unstubAllEnvs();
});

/** 40 newer facts from another persona, retracted and superseded ones, then 4 older live ones. */
const crowded = () => [
  ...Array.from({ length: 40 }, (_, i) => fact('maya', i, i)),
  fact('ferni', 90, 50, { retracted: true }),
  fact('ferni', 91, 51, { retracted: true }),
  fact('ferni', 92, 52, { supersededAt: at(10) }),
  fact('ferni', 1, 100),
  fact('ferni', 2, 101),
  fact('ferni', 3, 102),
  fact('ferni', 4, 103),
];

describe('LEDGER_RECALL_BY_PERSONA off (the default): the old read, as on main', () => {
  beforeEach(() => {
    vi.stubEnv('LEDGER_RECALL_BY_PERSONA', '');
  });

  it('reads the newest limit*3 facts of every persona once, with no filtered query', async () => {
    fake.state.rows = crowded();
    // The crowding this PR fixes is still there with the flag off: the 30 newest are all maya's.
    expect(await recall(10)).toEqual([]);
    expect(fake.state.reads).toEqual(['orderBy saidAt desc, limit 30']);
  });

  it("filters this persona's live facts after the read, newest first, at most the limit", async () => {
    fake.state.rows = [
      fact('maya', 1, 1),
      fact('ferni', 1, 2),
      fact('ferni', 9, 3, { retracted: true }),
      fact('ferni', 8, 4, { supersededAt: at(1) }),
      fact('ferni', 2, 5),
      fact('ferni', 3, 6),
    ];
    expect(await recall(2)).toEqual(['ferni fact 1', 'ferni fact 2']);
    expect(fake.state.reads).toEqual(['orderBy saidAt desc, limit 6']);
  });

  it('sends no query the missing index would refuse, and logs no fallback', async () => {
    fake.state.missingIndex = true;
    fake.state.rows = [fact('ferni', 1, 1)];
    expect(await recall(10)).toEqual(['ferni fact 1']);
    expect([fake.state.gets, fake.state.refused]).toEqual([1, 0]);
  });
});

describe.each([
  ['off', ''],
  ['on', 'on'],
])('LEDGER_RECALL_BY_PERSONA %s: one user', (_label, value) => {
  it("returns none of another user's facts", async () => {
    vi.stubEnv('LEDGER_RECALL_BY_PERSONA', value);
    fake.state.rows = [
      fact('ferni', 1, 1, { user: 'u1' }),
      fact('ferni', 2, 2, { user: 'u2' }),
      fact('ferni', 3, 3, { user: 'u1' }),
    ];
    expect(await recall(10, 'u2')).toEqual(['ferni fact 2']);
  });
});

describe('LEDGER_RECALL_BY_PERSONA on: one persona in the query', () => {
  beforeEach(() => {
    vi.stubEnv('LEDGER_RECALL_BY_PERSONA', 'on');
  });

  it("keeps a persona's older facts when 40 newer facts from another persona and retracted ones sit on top", async () => {
    fake.state.rows = crowded();
    expect(await recall(10)).toEqual([
      'ferni fact 1',
      'ferni fact 2',
      'ferni fact 3',
      'ferni fact 4',
    ]);
    expect(fake.state.reads[0]).toBe('where personaId == ferni, orderBy saidAt desc, limit 30');
  });

  it('reads past a page of retracted facts to fill the limit', async () => {
    fake.state.rows = [
      ...Array.from({ length: 7 }, (_, i) => fact('ferni', 50 + i, i, { retracted: true })),
      fact('ferni', 1, 100),
      fact('ferni', 2, 101),
      fact('ferni', 3, 102),
    ];
    expect(await recall(2)).toEqual(['ferni fact 1', 'ferni fact 2']);
  });

  it('still returns at most the limit, newest first', async () => {
    fake.state.rows = Array.from({ length: 25 }, (_, i) => fact('ferni', i, i));
    expect(await recall(10)).toEqual(Array.from({ length: 10 }, (_, i) => `ferni fact ${i}`));
  });

  it('asks the next page only for the facts still missing, so it never returns more than the limit', async () => {
    // Page 1 (30 reads for limit 10) holds 3 live facts among 27 retracted; page 2 is 30 live.
    fake.state.rows = [
      ...Array.from({ length: 30 }, (_, i) =>
        fact('ferni', 100 + i, i, i % 10 === 0 ? {} : { retracted: true })
      ),
      ...Array.from({ length: 30 }, (_, i) => fact('ferni', i, 100 + i)),
    ];
    expect(await recall(10)).toEqual([
      'ferni fact 100',
      'ferni fact 110',
      'ferni fact 120',
      ...Array.from({ length: 7 }, (_, i) => `ferni fact ${i}`),
    ]);
    expect(fake.state.gets).toBe(2);
  });

  it('stops after 4 reads when every fact is retracted', async () => {
    fake.state.rows = Array.from({ length: 100 }, (_, i) =>
      fact('ferni', i, i, { retracted: true })
    );
    expect(await recall(2)).toEqual([]);
    expect(fake.state.gets).toBe(4);
  });

  it('falls back to the old read while the index is not live, still for this persona only', async () => {
    fake.state.missingIndex = true;
    fake.state.rows = [
      fact('maya', 1, 1),
      fact('ferni', 1, 2),
      fact('ferni', 2, 3, { retracted: true }),
    ];
    expect(await recall(10)).toEqual(['ferni fact 1']);
    expect(fake.state.reads).toEqual([
      'where personaId == ferni, orderBy saidAt desc, limit 30',
      'orderBy saidAt desc, limit 30',
    ]);
    expect(fake.state.refused).toBe(1);
  });

  it('passes any other read error on to the caller, without the fallback read', async () => {
    fake.state.failCode = 14;
    fake.state.rows = [fact('ferni', 1, 1)];
    await expect(recall(10)).rejects.toThrow('UNAVAILABLE');
    expect(fake.state.gets).toBe(1);
  });
});
