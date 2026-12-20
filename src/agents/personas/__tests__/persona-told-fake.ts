/**
 * A small Firestore for persona_told with the query semantics recall relies on: equality
 * `where`, one `orderBy`, `limit`, `startAfter(doc)`. It records each read's query shape, counts
 * refused reads, and can refuse filtered queries the way Firestore does while a composite index
 * is missing. Any write is recorded in `writes`, so a test can show recall keeps nothing.
 *
 * Use it from a test as:
 *   vi.mock('../../../utils/firestore-utils.js', async () => {
 *     const { personaToldFake } = await import('./persona-told-fake.js');
 *     return { getFirestoreDb: () => personaToldFake.db };
 *   });
 */
type Row = Record<string, unknown>;

interface Spec {
  user?: string;
  where?: [string, unknown];
  order?: [string, 'asc' | 'desc'];
  limit?: number;
  after?: Row;
}

const state = {
  rows: [] as Row[],
  gets: 0,
  refused: 0,
  reads: [] as string[],
  writes: [] as string[],
  missingIndex: false,
  failCode: 0,
};

const write =
  (what: string) =>
  (..._args: unknown[]): Promise<void> => {
    state.writes.push(what);
    return Promise.resolve();
  };

interface FakeQuery {
  where: (field: string, op: string, value: unknown) => FakeQuery;
  orderBy: (field: string, dir?: 'asc' | 'desc') => FakeQuery;
  limit: (n: number) => FakeQuery;
  startAfter: (doc: { data: () => Row }) => FakeQuery;
  add: (...args: unknown[]) => Promise<void>;
  doc: () => Record<'set' | 'update' | 'delete', (...args: unknown[]) => Promise<void>>;
  get: () => Promise<{ docs: Array<{ data: () => Row }> }>;
}

const query = (spec: Spec): FakeQuery => ({
  where: (field: string, op: string, value: unknown) => {
    if (op !== '==') throw new Error(`fake supports == only, got ${op}`);
    return query({ ...spec, where: [field, value] });
  },
  orderBy: (field: string, dir: 'asc' | 'desc' = 'asc') => query({ ...spec, order: [field, dir] }),
  limit: (n: number) => query({ ...spec, limit: n }),
  startAfter: (doc: { data: () => Row }) => query({ ...spec, after: doc.data() }),
  add: write('add'),
  doc: () => ({ set: write('set'), update: write('update'), delete: write('delete') }),
  get: () =>
    Promise.resolve().then(() => {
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
    }),
});

const db = {
  collection: (name: string): { doc: (user: string) => { collection: () => FakeQuery } } => {
    if (name !== 'bogle_users') throw new Error(`fake holds bogle_users only, got ${name}`);
    return { doc: (user: string) => ({ collection: () => query({ user }) }) };
  },
  /** firestoreLedgerStore.save writes in a batch: each set is recorded as it is queued. */
  batch: (): { set: (...args: unknown[]) => Promise<void>; commit: () => Promise<void> } => ({
    set: write('batch.set'),
    commit: () => Promise.resolve(),
  }),
};

/** Back to an empty store with no reads, refusals or writes. */
function reset(): void {
  state.rows = [];
  state.gets = 0;
  state.refused = 0;
  state.reads = [];
  state.writes = [];
  state.missingIndex = false;
  state.failCode = 0;
}

export const personaToldFake = { state, db, reset };
