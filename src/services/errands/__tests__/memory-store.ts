/** An in-memory ErrandStore for tests of errand callers (intake, the errand tools). */
import {
  DEFAULT_POLICY,
  step,
  type Effect,
  type Errand,
  type ErrandEvent,
  type CallsInFlight,
  type ErrandStore,
  type NewErrand,
  type Signal,
} from '../index.js';

/** An in-memory ErrandStore that keeps what save() queued; `lose` makes the next saves lose. */
export function memoryStore(): ErrandStore &
  CallsInFlight & {
    rows: Map<string, Errand>;
    /** Provider refs by idemKey, as the runner would save them on the outbox. */
    refs: Map<string, string>;
    queued: Effect[];
    logged: ErrandEvent[];
    lose: number;
  } {
  const rows = new Map<string, Errand>();
  const queued: Effect[] = [];
  const logged: ErrandEvent[] = [];
  const refs = new Map<string, string>();
  let n = 0;
  const store = {
    rows,
    refs,
    queued,
    logged,
    lose: 0,
    create: async (e: NewErrand, now: Date, stepVersion: number): Promise<Errand> => {
      const at = now.toISOString();
      const errand: Errand = {
        ...e,
        id: `err_${++n}`,
        state: 'planning',
        step: 'planning',
        stepVersion,
        revision: 0,
        nextWakeAt: null,
        candidates: [],
        pending: null,
        queue: [],
        asks: 0,
        approvals: [],
        createdAt: at,
        updatedAt: at,
      };
      rows.set(errand.id, errand);
      return errand;
    },
    get: async (_userId: string, id: string) => rows.get(id) ?? null,
    open: async (userId: string) =>
      [...rows.values()].filter((e) => e.userId === userId && !e.closedAt),
    due: async () => [],
    calling: async (now: Date) =>
      [...rows.values()].filter(
        (e) => e.state === 'acting' && Date.parse(e.nextWakeAt ?? '') > now.getTime()
      ),
    providerRef: async (_userId: string, _errandId: string, idemKey: string) =>
      refs.get(idemKey) ?? null,
    save: async (
      next: Errand,
      expected: number,
      events: readonly ErrandEvent[] = [],
      effects: readonly Effect[] = []
    ) => {
      if (store.lose > 0) {
        store.lose -= 1;
        const cur = rows.get(next.id);
        if (cur) rows.set(next.id, { ...cur, revision: cur.revision + 1 });
        return false;
      }
      if (rows.get(next.id)?.revision !== expected) return false;
      rows.set(next.id, next);
      logged.push(...events);
      queued.push(...effects);
      return true;
    },
    events: async () => logged,
  };
  return store;
}

/** Runs one signal through the rules and saves it, as a writer outside intake would. */
export async function applySignal(
  store: ErrandStore,
  id: string,
  signal: Signal,
  now: Date
): Promise<void> {
  const e = await store.get('user_1', id);
  if (!e) throw new Error(`no errand ${id}`);
  const out = step(e, signal, { now, policy: DEFAULT_POLICY, prefs: {} });
  await store.save(out.next, e.revision, out.events, out.effects);
}
