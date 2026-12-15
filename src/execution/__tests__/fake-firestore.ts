import type { Firestore } from '@google-cloud/firestore';

interface FakeDoc {
  data: Record<string, unknown>;
}

/**
 * Minimal in-memory Firestore double supporting collections, queries,
 * transactions, batch deletes, and recursive delete for unit tests.
 */
export function createFakeFirestore() {
  const cols = new Map<string, Map<string, FakeDoc>>();
  const colMap = (name: string) => {
    let m = cols.get(name);
    if (!m) {
      m = new Map();
      cols.set(name, m);
    }
    return m;
  };

  const makeDocRef = (colName: string, id: string) => ({
    id,
    path: `${colName}/${id}`,
    get: async () => {
      const found = colMap(colName).get(id);
      return {
        id,
        exists: Boolean(found),
        data: () => (found ? structuredClone(found.data) : undefined),
      };
    },
    set: async (data: Record<string, unknown>) => {
      colMap(colName).set(id, { data: structuredClone(data) });
    },
    update: async (patch: Record<string, unknown>) => {
      const prev = colMap(colName).get(id);
      if (!prev) throw Object.assign(new Error('not found'), { code: 5 });
      colMap(colName).set(id, { data: { ...prev.data, ...structuredClone(patch) } });
    },
    delete: async () => {
      colMap(colName).delete(id);
    },
    listCollections: async () => [],
  });

  const makeQuery = (
    colName: string,
    filters: Array<{ field: string; op: string; val: unknown }>,
    lim?: number
  ) => {
    const query = {
      where: (field: string, op: string, val: unknown) =>
        makeQuery(colName, [...filters, { field, op, val }], lim),
      limit: (n: number) => makeQuery(colName, filters, n),
      orderBy: () => query,
      startAfter: () => makeQuery(colName, filters, 0),
      select: () => query,
      get: async () => {
        const docs = [...colMap(colName).entries()]
          .filter(([, doc]) =>
            filters.every((f) => {
              const v = doc.data[f.field];
              if (f.op === '==') return v === f.val;
              if (f.op === '<=')
                return typeof v === 'string' && typeof f.val === 'string' && v <= f.val;
              return true;
            })
          )
          .slice(0, lim ?? 1000)
          .map(([id, doc]) => ({
            id,
            exists: true,
            ref: makeDocRef(colName, id),
            data: () => structuredClone(doc.data),
          }));
        return { docs, empty: docs.length === 0, size: docs.length };
      },
      count: () => ({
        get: async () => {
          const snap = await query.get();
          return { data: () => ({ count: snap.size }) };
        },
      }),
    };
    return query;
  };

  const db = {
    collection: (name: string) => ({
      doc: (id: string) => makeDocRef(name, id),
      where: (field: string, op: string, val: unknown) => makeQuery(name, [{ field, op, val }]),
      orderBy: () => makeQuery(name, []),
      limit: (n: number) => makeQuery(name, [], n),
      listDocuments: async () => [...colMap(name).keys()].map((id) => makeDocRef(name, id)),
      get: async () => makeQuery(name, []).get(),
    }),
    doc: (path: string) => {
      const [colName, id] = path.split('/');
      return makeDocRef(colName, id);
    },
    recursiveDelete: async (ref: { delete: () => Promise<void> }) => {
      await ref.delete();
    },
    runTransaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
      const tx = {
        get: (ref: { get: () => Promise<unknown> }) => ref.get(),
        set: (
          ref: { set: (d: Record<string, unknown>) => Promise<void> },
          data: Record<string, unknown>
        ) => ref.set(data),
        delete: (ref: { delete: () => Promise<void> }) => ref.delete(),
      };
      return fn(tx);
    },
    batch: () => {
      const ops: Array<() => Promise<void>> = [];
      return {
        delete: (ref: { delete: () => Promise<void> }) => ops.push(() => ref.delete()),
        commit: async () => {
          for (const op of ops) await op();
        },
      };
    },
  };

  return { db: db as unknown as Firestore, cols };
}
