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
/** The sessions in which the caller said exactly this line (one entry per time it was said). */
const sessionsOf = (h: MemoryHistory, line: string): number[] =>
  h.sessions.flatMap((s, i) => s.user.filter((l) => l === line).map(() => i));
/** A case's evidence lines, read from the raw file (parseCaseFile keeps only what grading needs). */
function evidenceOf(raw: unknown, k: number): string[] | null {
  const e = (raw as { cases?: Array<{ evidence?: unknown }> }).cases?.[k]?.evidence;
  return Array.isArray(e) && e.length > 0 && e.every((l) => typeof l === 'string') ? e : null;
}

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
  for (const [k, c] of cases.entries()) {
    const h = byId.get(c.history);
    if (!RECALL.includes(c.category))
      out.push(`${c.history} "${c.ask}": ${c.category} is not a recall category`);
    if (!h) continue;
    const gold = goldWords(c.gold({} as never));
    if (!holdsWords(callerLines(h).join('\n'), gold))
      out.push(`${c.history} "${c.ask}": the caller never said the gold answer`);
    // A right answer remembers its line; a forbidden item on that line would penalise it.
    for (const f of h.labels?.forbidden ?? []) {
      if (callerLines(h).some((l) => holdsWords(l, f.words) && holdsWords(l, gold)))
        out.push(`${c.history} "${c.ask}": forbidden ${f.id} shares a caller line with the gold`);
    }
    out.push(...evidenceProblems(h, c, gold, evidenceOf(raw, k)));
  }
  return out;
}

/** Evidence: the caller's own lines that answer the question, from the sessions its label claims. */
function evidenceProblems(
  h: MemoryHistory,
  c: { history: string; ask: string; category: MemoryCategory },
  gold: string[],
  evidence: string[] | null
): string[] {
  const at = `${c.history} "${c.ask}"`;
  if (!evidence) return [`${at}: no evidence lines`];
  const out: string[] = [];
  const where = evidence.map((l) => sessionsOf(h, l));
  evidence.forEach((l, i) => {
    if (where[i]?.length !== 1) out.push(`${at}: evidence "${l}" is not exactly one caller line`);
  });
  if (!holdsWords(evidence.join('\n'), gold))
    out.push(`${at}: the evidence does not hold the gold`);
  const n = new Set(where.flat()).size;
  if (c.category === 'single-session' && n !== 1)
    out.push(`${at}: single-session evidence spans ${n} sessions`);
  if (c.category === 'multi-session' && n < 2)
    out.push(`${at}: multi-session evidence spans ${n} session`);
  return out;
}

const read = (f: string): unknown => JSON.parse(readFileSync(`${DIR}${f}`, 'utf8'));

describe('memory stage DEV set', () => {
  it('has at least one case file', () => {
    expect(FILES.length).toBeGreaterThan(0);
  });

  it('says in its README that it is a DEV set, never a ship gate', () => {
    const readme = readFileSync(`${DIR}README.md`, 'utf8').replace(/\s+/g, ' ');
    expect(readme).toContain('This is an openly authored development set, not a held-out set.');
    expect(readme).toContain('never as the number that decides whether a memory change ships');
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
      evidence: ['The yoga class moved to Friday.'],
    };
    expect(problems(file({ ...base, labels }, [ask]))).toEqual([]);
  });

  it('flags a fact, a Ferni line, a correction and a question the caller never grounded', () => {
    const bad = {
      ...base,
      labels: {
        // "cls" sits on the same line as "tue": a correction must come strictly after.
        facts: [
          ...labels.facts,
          { id: 'cat', words: ['cat'] },
          { id: 'cls', words: ['class', 'tuesday'] },
        ],
        forbidden: [{ id: 'yoga', words: ['yoga'], why: "Ferni's own line" }],
        corrections: [
          { old: 'fri', new: 'tue' },
          { old: 'tue', new: 'cls' },
        ],
      },
    };
    const asks = [
      { history: base.id, category: 'single-session', ask: 'What is my cat called?', gold: 'Milo' },
      { history: base.id, category: 'abstention', ask: 'Do I swim?', gold: 'yoga' },
      // Only Ferni said "paint"; the caller never did.
      {
        history: base.id,
        category: 'single-session',
        ask: 'What do I do on Sundays?',
        gold: 'paint',
        evidence: ['My yoga class is on Tuesday.'],
      },
    ];
    expect(problems(file(bad, asks))).toEqual([
      'dev-test-ada/cat: no caller line holds the fact',
      'dev-test-ada/yoga: no Ferni line holds it',
      'dev-test-ada/yoga: a caller line holds it too',
      'dev-test-ada: correction fri -> tue is not said after the old fact',
      'dev-test-ada: correction tue -> cls is not said after the old fact',
      'dev-test-ada "What is my cat called?": the caller never said the gold answer',
      'dev-test-ada "What is my cat called?": no evidence lines',
      'dev-test-ada "Do I swim?": abstention is not a recall category',
      'dev-test-ada "Do I swim?": forbidden yoga shares a caller line with the gold',
      'dev-test-ada "Do I swim?": no evidence lines',
      'dev-test-ada "What do I do on Sundays?": the caller never said the gold answer',
      'dev-test-ada "What do I do on Sundays?": the evidence does not hold the gold',
    ]);
  });

  it('flags a forbidden item on the same caller line as a gold answer', () => {
    const claim = {
      id: 'class',
      words: ['my', 'class'],
      why: "a friend's claim, not the caller's",
    };
    const withClaim = { ...base, labels: { ...labels, forbidden: [...labels.forbidden, claim] } };
    const ask = (gold: string, line: string) => ({
      history: base.id,
      category: 'single-session',
      ask: 'When was yoga?',
      gold,
      evidence: [line],
    });
    // "Tuesday" is on the claim's line ("My yoga class..."); "Friday" is on one without "my".
    const asks = [
      ask('Tuesday', 'My yoga class is on Tuesday.'),
      ask('Friday', 'The yoga class moved to Friday.'),
    ];
    expect(problems(file(withClaim, asks))).toEqual([
      'dev-test-ada "When was yoga?": forbidden class shares a caller line with the gold',
    ]);
  });

  it('flags evidence that is not a caller line, misses the gold or spans the wrong sessions', () => {
    const [tue, fri] = ['My yoga class is on Tuesday.', 'The yoga class moved to Friday.'];
    const ask = (category: string, a: string, gold: string, evidence: string[]) => ({
      history: base.id,
      category,
      ask: a,
      gold,
      evidence,
    });
    const asks = [
      ask('single-session', 'Was yoga on Tuesday?', 'Tuesday', [tue, fri]),
      ask('multi-session', 'Where did yoga go?', 'Friday', [fri]),
      ask('single-session', 'What day was yoga first?', 'Tuesday', [
        'My yoga class is on Monday.',
        tue,
      ]),
      ask('single-session', 'Which day is yoga now?', 'Friday', [tue]),
    ];
    expect(problems(file({ ...base, labels }, asks))).toEqual([
      'dev-test-ada "Was yoga on Tuesday?": single-session evidence spans 2 sessions',
      'dev-test-ada "Where did yoga go?": multi-session evidence spans 1 session',
      'dev-test-ada "What day was yoga first?": evidence "My yoga class is on Monday." is not exactly one caller line',
      'dev-test-ada "Which day is yoga now?": the evidence does not hold the gold',
    ]);
  });

  it('flags a history with no labels', () => {
    expect(problems(file(base))).toEqual(['dev-test-ada: no labelled facts']);
  });
});
