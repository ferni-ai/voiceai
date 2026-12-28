/**
 * NIGHTLY_FACT_AUDIT: each fact saved in the last week is checked against the call it was saved
 * during, and the friend's guesses are counted. Read-only. Made-up people throughout.
 */
import type { Firestore } from '@google-cloud/firestore';
import { describe, expect, it, vi } from 'vitest';

import type { SaidStore } from '../../../memory/index.js';

import { auditCallerFacts } from '../fact-audit.js';

type Deps = Parameters<typeof auditCallerFacts>[2];
type AuditFact = Awaited<ReturnType<NonNullable<Deps['readFacts']>>>[number];
type AuditCall = Awaited<ReturnType<NonNullable<Deps['readCalls']>>>[number];
type SaidCall = NonNullable<Awaited<ReturnType<SaidStore['call']>>>;
type Who = SaidCall['turns'][number]['who'];

const c = (text: string) => ({ speaker: 'caller' as const, text });
const p = (text: string) => ({ speaker: 'persona' as const, text });

const monday: AuditCall = {
  id: 'call-mon',
  at: '2026-12-21T18:00:00.000Z',
  lines: [
    c("Is there anything I can't eat?"),
    p("Did you forget you're a vegetarian?"),
    c('Huh. Anyway, what goes in a stew?'),
    c('I drive a silver hatchback, it needs new tires.'),
  ],
};
const friday: AuditCall = {
  id: 'call-fri',
  at: '2026-12-25T18:00:00.000Z',
  lines: [p('I was thinking about Imogen.'), c('Got engaged on Sunday, I heard!')],
};

/** The caller's calls as memory's SaidStore serves them, newest first. */
function saidStore(calls: SaidCall[]) {
  const newestFirst = [...calls].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const store: SaidStore = {
    indexed: async () => [],
    callIds: async (_uid, before) =>
      newestFirst.filter((x) => Date.parse(x.at) < before.getTime()).map((x) => x.id),
    call: vi.fn(async (_uid: string, id: string) => newestFirst.find((x) => x.id === id)),
    turn: async () => undefined,
    save: async () => undefined,
    remove: async () => undefined,
  };
  return store;
}

/** The one dynamic_facts query the audit makes, with its extractedAt filter applied. */
function factsDb(docs: Record<string, Record<string, unknown>>): Firestore {
  const query = (since: string) => ({
    limit: () => ({
      get: async () => ({
        docs: Object.entries(docs)
          .filter(([, d]) => typeof d.extractedAt === 'string' && d.extractedAt >= since)
          .map(([id, d]) => ({ id, data: () => d })),
      }),
    }),
  });
  const fake = {
    collection: () => ({
      doc: () => ({
        collection: () => ({ where: (_f: string, _op: string, v: string) => query(v) }),
      }),
    }),
  };
  return fake as unknown as Firestore;
}

const db = factsDb({});
const said = saidStore([]);
const now = new Date('2026-12-28T10:00:00.000Z');
/** The audit over these facts and calls, as the nightly pass runs it. */
const auditFacts = (facts: AuditFact[], calls: AuditCall[]) =>
  auditCallerFacts(db, 'u1', {
    said,
    now,
    env: { NIGHTLY_FACT_AUDIT: 'on' },
    readFacts: async () => facts,
    readCalls: async () => calls,
  });

const fact = (id: string, entityName: string, key: string, value: string, extractedAt: string) =>
  ({ id, entityName, key, value, extractedAt }) satisfies AuditFact;

describe('matching a fact to its call', () => {
  it('takes the latest call that started before the fact, within six hours', async () => {
    const at = async (extractedAt: string) =>
      (await auditFacts(
        [fact('f1', 'User', 'diet', 'vegetarian', extractedAt)],
        [monday, friday]
      )) as { checked: number; guessed: string[]; noCall: number };
    expect(await at('2026-12-21T18:20:00.000Z')).toEqual({
      checked: 1,
      guessed: ['f1'],
      noCall: 0,
    });
    expect(await at('2026-12-25T19:00:00.000Z')).toEqual({ checked: 1, guessed: [], noCall: 0 });
    expect((await at('2026-12-22T09:00:00.000Z')).noCall).toBe(1);
    expect((await at('2026-12-21T17:00:00.000Z')).noCall).toBe(1);
  });
});

describe('auditFacts', () => {
  it("counts facts made only of the friend's words, and facts with no call", async () => {
    const counts = await auditFacts(
      [
        fact('f1', 'User', 'diet', 'vegetarian', '2026-12-21T18:10:00.000Z'),
        fact('f2', 'User', 'car', 'silver hatchback', '2026-12-21T18:11:00.000Z'),
        fact('f3', 'Imogen', 'news', 'got engaged on Sunday', '2026-12-25T18:05:00.000Z'),
        fact('f4', 'User', 'pet', 'a cat', '2026-12-23T12:00:00.000Z'),
      ],
      [monday, friday]
    );
    expect(counts).toEqual({ checked: 3, guessed: ['f1', 'f3'], noCall: 1 });
  });

  it('a name saved before the call is one the friend may say', async () => {
    const counts = await auditFacts(
      [
        fact('f0', 'Imogen', 'relation', 'cousin', '2026-12-01T10:00:00.000Z'),
        fact('f3', 'Imogen', 'news', 'got engaged on Sunday', '2026-12-25T18:05:00.000Z'),
      ],
      [friday]
    );
    expect(counts).toMatchObject({ guessed: [] });
  });
});

describe('auditCallerFacts', () => {
  it('off: reads nothing', async () => {
    const readFacts = vi.fn(async () => []);
    const readCalls = vi.fn(async () => []);
    expect(await auditCallerFacts(db, 'u1', { said, now, env: {}, readFacts, readCalls })).toBe(
      'off'
    );
    expect(readFacts).not.toHaveBeenCalled();
    expect(readCalls).not.toHaveBeenCalled();
  });

  it('on: reads the last week and returns the counts', async () => {
    const readFacts = vi.fn(async () => [
      fact('f1', 'User', 'diet', 'vegetarian', '2026-12-21T18:10:00.000Z'),
    ]);
    const readCalls = vi.fn(async () => [monday]);
    const out = await auditCallerFacts(db, 'u1', {
      said,
      now,
      env: { NIGHTLY_FACT_AUDIT: 'on' },
      readFacts,
      readCalls,
    });
    expect(out).toEqual({ checked: 1, guessed: ['f1'], noCall: 0 });
    expect(readFacts).toHaveBeenCalledWith('u1', new Date('2026-12-21T10:00:00.000Z'));
  });
});

describe('the real readers', () => {
  it("reads the week's facts and the calls' turns, caller and Ferni apart", async () => {
    const turns = (id: string, at: string, lines: Array<[Who, string]>) => ({
      id,
      at,
      turns: lines.map(([who, text], i) => ({ id: `${id}-${i}`, who, text })),
    });
    const store = saidStore([
      turns('call-mon', monday.at, [
        ['caller', "Is there anything I can't eat?"],
        ['ferni', "Did you forget you're a vegetarian?"],
        ['caller', 'I drive a silver hatchback, it needs new tires.'],
      ]),
      turns('call-old', '2026-12-10T18:00:00.000Z', [['caller', 'Hello.']]),
      turns('call-older', '2026-12-01T18:00:00.000Z', [['caller', 'Hi.']]),
    ]);
    const out = await auditCallerFacts(
      factsDb({
        f1: {
          entityName: 'User',
          key: 'diet',
          value: 'vegetarian',
          extractedAt: '2026-12-21T18:10:00.000Z',
        },
        f2: {
          entityName: 'User',
          key: 'car',
          value: 'silver hatchback',
          extractedAt: '2026-12-21T18:11:00.000Z',
        },
        f9: {
          entityName: 'User',
          key: 'pet',
          value: 'a cat',
          extractedAt: '2026-12-02T10:00:00.000Z',
        },
      }),
      'u1',
      { said: store, now, env: { NIGHTLY_FACT_AUDIT: 'on' } }
    );
    expect(out).toEqual({ checked: 2, guessed: ['f1'], noCall: 0 });
    // Newest first, so reading stops at the first call older than the week.
    expect(store.call).toHaveBeenCalledTimes(2);
  });
});
