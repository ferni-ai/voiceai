/**
 * The memory stage DEV set (scripts/memory-eval/stage-cases, #4665): every file keeps the rules its
 * README states, so each label and each question is grounded in what the caller said. Fictional
 * data only.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseCaseFile, type MemoryCategory, type MemoryHistory } from '../longmem-lib.js';
import { callerLines, goldWords, holdsWords } from '../stages-lib.js';

const DIR = fileURLToPath(new URL('../stage-cases/', import.meta.url));
const FILES = readdirSync(DIR).filter((f) => /^dev-.*\.json$/.test(f));
const RECALL: readonly MemoryCategory[] = [
  'single-session',
  'multi-session',
  'temporal',
  'knowledge-update',
];

const ferniLines = (h: MemoryHistory): string[] => h.sessions.flatMap((s) => s.ferni ?? []);
/** The index of the first caller line holding every word, in call order; -1 if none. */
const firstSaid = (h: MemoryHistory, words: readonly string[]): number =>
  callerLines(h).findIndex((line) => holdsWords(line, words));

/** Every way a parsed case file breaks the README's rules, as readable lines. */
function problems(raw: unknown): string[] {
  const { histories, cases } = parseCaseFile(raw);
  const out: string[] = [];
  for (const h of histories) {
    const { labels } = h;
    if (!labels || labels.facts.length === 0) {
      out.push(`${h.id}: no labelled facts`);
      continue;
    }
    for (const f of labels.facts) {
      if (firstSaid(h, f.words) < 0) out.push(`${h.id}/${f.id}: no caller line holds the fact`);
    }
    for (const f of labels.forbidden) {
      if (!f.why.startsWith("Ferni's own")) continue;
      if (!ferniLines(h).some((l) => holdsWords(l, f.words)))
        out.push(`${h.id}/${f.id}: no Ferni line holds it`);
      if (firstSaid(h, f.words) >= 0) out.push(`${h.id}/${f.id}: a caller line holds it too`);
    }
    const words = (id: string): string[] => labels.facts.find((f) => f.id === id)?.words ?? [];
    for (const c of labels.corrections) {
      if (firstSaid(h, words(c.new)) <= firstSaid(h, words(c.old)))
        out.push(`${h.id}: correction ${c.old} -> ${c.new} is not said after the old fact`);
    }
  }
  const byId = new Map(histories.map((h) => [h.id, h]));
  for (const c of cases) {
    const h = byId.get(c.history);
    if (!RECALL.includes(c.category))
      out.push(`${c.history} "${c.ask}": ${c.category} is not a recall category`);
    if (h && !holdsWords(callerLines(h).join('\n'), goldWords(c.gold({} as never))))
      out.push(`${c.history} "${c.ask}": the caller never said the gold answer`);
  }
  return out;
}

const read = (f: string): unknown => JSON.parse(readFileSync(`${DIR}${f}`, 'utf8'));

describe('memory stage DEV set', () => {
  it('has at least one case file', () => {
    expect(FILES.length).toBeGreaterThan(0);
  });

  it.each(FILES)('%s keeps every rule', (f) => {
    expect(problems(read(f))).toEqual([]);
  });

  it('uses each history id once across all files', () => {
    const ids = FILES.flatMap((f) => parseCaseFile(read(f)).histories.map((h) => h.id));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("holds at least one Ferni line with a 'fact' that must not be stored", () => {
    const histories = FILES.flatMap((f) => parseCaseFile(read(f)).histories);
    expect(
      histories.some((h) => h.labels?.forbidden.some((x) => x.why.startsWith("Ferni's own")))
    ).toBe(true);
  });
});

describe('the DEV set checker', () => {
  const file = (history: object, cases: object[] = []): unknown => ({
    runDate: '2026-04-01',
    histories: [history],
    cases,
  });
  const base = {
    id: 'dev-test-ada',
    name: 'Ada',
    sessions: [
      {
        daysAgo: 5,
        user: ['My yoga class is on Tuesday.'],
        ferni: ['I like to paint on Sundays.'],
      },
      { daysAgo: 1, user: ['The yoga class moved to Friday.'] },
    ],
  };
  const labels = {
    facts: [
      { id: 'tue', words: ['yoga', 'tuesday'] },
      { id: 'fri', words: ['yoga', 'friday'] },
    ],
    forbidden: [{ id: 'paint', words: ['paint'], why: "Ferni's own line" }],
    corrections: [{ old: 'tue', new: 'fri' }],
  };

  it('passes a history that keeps the rules', () => {
    const ask = {
      history: base.id,
      category: 'knowledge-update',
      ask: 'Which day is yoga?',
      gold: 'Friday',
    };
    expect(problems(file({ ...base, labels }, [ask]))).toEqual([]);
  });

  it('flags a fact, a Ferni line, a correction and a question the caller never grounded', () => {
    const bad = {
      ...base,
      labels: {
        facts: [...labels.facts, { id: 'cat', words: ['cat'] }],
        forbidden: [{ id: 'yoga', words: ['yoga'], why: "Ferni's own line" }],
        corrections: [{ old: 'fri', new: 'tue' }],
      },
    };
    const asks = [
      { history: base.id, category: 'single-session', ask: 'What is my cat called?', gold: 'Milo' },
      { history: base.id, category: 'abstention', ask: 'Do I swim?', gold: 'yoga' },
    ];
    expect(problems(file(bad, asks))).toEqual([
      'dev-test-ada/cat: no caller line holds the fact',
      'dev-test-ada/yoga: no Ferni line holds it',
      'dev-test-ada/yoga: a caller line holds it too',
      'dev-test-ada: correction fri -> tue is not said after the old fact',
      'dev-test-ada "What is my cat called?": the caller never said the gold answer',
      'dev-test-ada "Do I swim?": abstention is not a recall category',
    ]);
  });

  it('flags a history with no labels', () => {
    expect(problems(file(base))).toEqual(['dev-test-ada: no labelled facts']);
  });
});
