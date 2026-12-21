/**
 * A Firestore stand-in for tests of dynamic_entities readers (entity-docs.ts). It keeps the one
 * rule those readers broke on: orderBy leaves out every document that lacks the field. Rows are
 * keyed by collection path ('bogle_users/u1/dynamic_entities'); where() is ignored.
 */
type Data = Record<string, unknown>;
export type FakeRows = Record<string, Array<{ id: string; data: Data }>>;

export interface FakeQuery {
  doc: (id: string) => { id: string; collection: (name: string) => FakeQuery };
  select: (...fields: string[]) => FakeQuery;
  where: (...args: unknown[]) => FakeQuery;
  orderBy: (field: string, dir?: 'asc' | 'desc') => FakeQuery;
  limit: (n: number) => FakeQuery;
  get: () => Promise<{
    empty: boolean;
    size: number;
    docs: Array<{ id: string; data: () => Data }>;
  }>;
}

function rank(a: unknown, b: unknown): number {
  const [x, y] = [String(a), String(b)];
  if (x === y) return 0;
  return x < y ? -1 : 1;
}

function query(
  rows: FakeRows,
  path: string,
  docs: Array<{ id: string; data: Data }>,
  fields?: string[]
): FakeQuery {
  const next = (d: typeof docs, f = fields): FakeQuery => query(rows, path, d, f);
  return {
    doc: (id) => ({ id, collection: (name) => collection(rows, `${path}/${id}/${name}`) }),
    select: (...f) => next(docs, f),
    where: () => next(docs),
    orderBy: (field, dir = 'asc') =>
      next(
        docs
          .filter((d) => d.data[field] !== undefined)
          .sort((a, b) => (dir === 'desc' ? -1 : 1) * rank(a.data[field], b.data[field]))
      ),
    limit: (n) => next(docs.slice(0, n)),
    get: async () => {
      await Promise.resolve(); // like Firestore, the snapshot arrives on a later tick
      return {
        empty: docs.length === 0,
        size: docs.length,
        docs: docs.map((d) => {
          const shown = fields
            ? Object.fromEntries(fields.filter((f) => f in d.data).map((f) => [f, d.data[f]]))
            : d.data;
          return { id: d.id, data: () => shown };
        }),
      };
    },
  };
}

function collection(rows: FakeRows, path: string): FakeQuery {
  return query(rows, path, rows[path] ?? []);
}

/** A db whose collection(path) reads `rows` (live: later changes to `rows` are seen). */
export function fakeFirestore(rows: FakeRows): { collection: (name: string) => FakeQuery } {
  return { collection: (name) => collection(rows, name) };
}
