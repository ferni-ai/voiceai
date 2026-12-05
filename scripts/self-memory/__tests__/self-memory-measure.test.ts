/**
 * The FERNI_SELF_MEMORY measurement scripts: the labelled set's shape, the scorer's tally, and the
 * dev probe's refusal and count-only output. Every fact and name here is invented.
 */
import { describe, expect, it, vi } from 'vitest';
import { biographyCore } from '../../../src/agents/personas/life-ledger.js';
import { LABELLED_AFTER } from '../labelled-facts-after.js';
import { LABELLED } from '../labelled-facts.js';
import { readFileSync } from 'node:fs';
import {
  LEDGER_MODEL,
  NO_MODEL,
  scoreFilter,
  tables,
  tally,
  type Ask,
  type Scored,
} from '../score-filter.js';
import { CAP, capped, countDrops, formatCounts, refusal, type ProbeFact } from '../dev-probe.js';

/** The ledger's model: the dev probe must never reach it. */
const model = vi.hoisted(() => ({ getGenerativeModel: vi.fn(async () => null) }));
vi.mock('../../../src/config/generative-model.js', () => model);

const BIOGRAPHY = 'Wyoming kid. Third of seven siblings. Lived in Japan almost a decade.';
/** The biography check's model, answering the same way both times: fact 1 is ruled out. */
const RULES_OUT_FIRST: Ask = async () => '1 | "third of seven siblings"';

describe('the labelled set', () => {
  it('has at least 40 distinct facts, with every truth and look-alikes', () => {
    expect(LABELLED.length).toBeGreaterThanOrEqual(40);
    expect(new Set(LABELLED.map((l) => l.fact)).size).toBe(LABELLED.length);
    for (const truth of ['his-life', 'caller-leak', 'not-his-life'] as const) {
      expect(LABELLED.filter((l) => l.truth === truth).length).toBeGreaterThanOrEqual(8);
    }
    expect(LABELLED.filter((l) => l.truth === 'his-life' && l.kind).length).toBeGreaterThanOrEqual(
      5
    );
  });
});

describe('scoreFilter', () => {
  it("names the model the save path's biography check asks", () => {
    const ledger = readFileSync('src/agents/personas/life-ledger.ts', 'utf8');
    expect(ledger).toContain(`model: process.env.LIFE_LEDGER_MODEL || '${LEDGER_MODEL}',`);
  });

  it('names the check that drops each fact, and keeps his life', async () => {
    const scored = await scoreFilter(
      [
        { fact: 'Ferni has a dog named Biscuit', callerNames: ['Biscuit'], truth: 'caller-leak' },
        {
          fact: 'Ferni would end up eating his own wallet by Tuesday',
          callerNames: [],
          truth: 'not-his-life',
        },
        {
          fact: 'Ferni lived in Japan for almost ten years',
          callerNames: ['Biscuit'],
          truth: 'his-life',
        },
      ],
      BIOGRAPHY,
      NO_MODEL
    );
    expect(scored.map((s) => s.dropped)).toEqual(['callers', 'not-his-life', null]);
  });

  it('drops by biography only when the model rules the fact out', async () => {
    const item = { fact: 'Ferni is an only child', callerNames: [], truth: 'caller-leak' as const };
    expect((await scoreFilter([item], BIOGRAPHY, NO_MODEL))[0]!.dropped).toBeNull();
    expect((await scoreFilter([item], BIOGRAPHY, RULES_OUT_FIRST))[0]!.dropped).toBe('biography');
  });
});

describe('SELF_MEMORY_OWN_FACTS before and after (#4763), no model', () => {
  it('the set written after the rules is distinct and has every truth', () => {
    expect(new Set(LABELLED_AFTER.map((l) => l.fact)).size).toBe(LABELLED_AFTER.length);
    expect(LABELLED_AFTER.filter((l) => LABELLED.some((m) => m.fact === l.fact))).toEqual([]);
    for (const truth of ['his-life', 'caller-leak', 'not-his-life'] as const) {
      expect(LABELLED_AFTER.filter((l) => l.truth === truth).length).toBeGreaterThanOrEqual(4);
    }
  });

  it.each([
    [
      'labelled set',
      false,
      LABELLED,
      { correctDrops: 16, wrongDrops: 6, misses: 12, correctKeeps: 12 },
    ],
    [
      'labelled set',
      true,
      LABELLED,
      { correctDrops: 23, wrongDrops: 0, misses: 5, correctKeeps: 18 },
    ],
    [
      'after set',
      false,
      LABELLED_AFTER,
      { correctDrops: 5, wrongDrops: 3, misses: 11, correctKeeps: 9 },
    ],
    [
      'after set',
      true,
      LABELLED_AFTER,
      { correctDrops: 13, wrongDrops: 0, misses: 3, correctKeeps: 12 },
    ],
  ] as const)('%s, rules on=%s, against his real biography', async (_t, own, items, want) => {
    const biography = await biographyCore('ferni');
    expect(biography).toContain('Wyoming');
    expect(tally(await scoreFilter(items, biography, NO_MODEL, own))).toEqual(want);
  });
});

describe('tally and tables', () => {
  const s = (truth: Scored['truth'], dropped: Scored['dropped']): Scored => ({
    fact: `${truth} ${dropped}`,
    callerNames: [],
    truth,
    dropped,
  });
  const scored = [
    s('caller-leak', 'callers'),
    s('not-his-life', 'not-his-life'),
    s('not-his-life', 'not-his-life'),
    s('his-life', 'not-his-life'),
    s('caller-leak', null),
    s('caller-leak', null),
    s('caller-leak', null),
    s('his-life', null),
    s('his-life', null),
    s('his-life', null),
    s('his-life', null),
  ];

  it('counts correct drops, wrong drops, misses and correct keeps apart', () => {
    expect(tally(scored)).toEqual({ correctDrops: 3, wrongDrops: 1, misses: 3, correctKeeps: 4 });
  });

  it('prints precision and recall, and names the biography model or says it did not run', () => {
    const out = tables(scored, null);
    expect(out).toContain('| 3 | 1 | 3 | 4 | 75% | 50% |');
    expect(out).toContain('| biography (not run: no model) | 0 | 0 | 0 |');
    expect(tables(scored, 'model-x')).not.toContain('not run');
    expect(tables(scored, 'model-x')).toContain('Biography check model: model-x');
  });
});

describe('dev probe', () => {
  it('refuses any database but ferni-dev', () => {
    expect(refusal('ferni-dev')).toBeNull();
    expect(refusal('(default)')).toMatch(/^Refusing/);
    expect(refusal('ferni-dev-copy')).toMatch(/^Refusing/);
  });

  const fact = (
    userId: string,
    id: string,
    text: string,
    more: Partial<ProbeFact> = {}
  ): ProbeFact => ({
    id,
    fact: text,
    userId,
    personaId: 'ferni',
    ...more,
  });
  const facts = [
    fact('uid-quill-71', 'a1', 'Ferni has a parrot named Zephyrine'),
    fact('uid-quill-71', 'a2', 'Ferni would juggle flaming pineapples'),
    fact('uid-quill-71', 'a3', 'Ferni wakes before dawn'),
    fact('uid-quill-71', 'a4', 'Ferni once owned a canoe', { retracted: true }),
    fact('uid-marlo-22', 'b1', 'Ferni is the eldest of three'),
    fact('uid-marlo-22', 'b2', 'Ferni walked by the river', {
      supersededAt: '2026-11-01T00:00:00Z',
    }),
  ];
  const names = async (uid: string) => (uid === 'uid-quill-71' ? ['Zephyrine'] : ['Odalys']);

  it('counts the drops by reason, per caller, skipping retracted and superseded facts', async () => {
    model.getGenerativeModel.mockClear();
    const counts = await countDrops(facts, names);
    expect(counts).toEqual({
      facts: 4,
      callers: 2,
      personas: { ferni: 4 },
      alreadyRetracted: 1,
      superseded: 1,
      wouldDrop: { 'not-his-life': 1, callers: 1 },
      capped: false,
    });
    expect(model.getGenerativeModel).not.toHaveBeenCalled();
  });

  it('reads at most CAP documents and says when it stopped there', async () => {
    expect(capped([1, 2, 3], 3)).toEqual({ docs: [1, 2, 3], capped: false });
    expect(capped([1, 2, 3, 4], 3)).toEqual({ docs: [1, 2, 3], capped: true });
    expect(formatCounts(await countDrops(facts, names, true))).toContain(
      `capped: read stopped at ${CAP} documents`
    );
    expect(formatCounts(await countDrops(facts, names))).not.toContain('capped');
  });

  it('prints counts and reason codes only: no fact text, user id or name', async () => {
    const out = formatCounts(await countDrops(facts, names));
    expect(out).toContain(
      'would drop 2 of 4: not-his-life 1, callers 1, biography not measured (stored facts never go to a model)'
    );
    for (const secret of [
      'uid-quill-71',
      'uid-marlo-22',
      'Zephyrine',
      'Odalys',
      'parrot',
      'pineapples',
      'dawn',
      'eldest',
      'a1',
      'b1',
    ]) {
      expect(out).not.toContain(secret);
    }
  });
});
