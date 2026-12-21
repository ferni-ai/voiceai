/**
 * A public memory benchmark (LongMemEval) as stage cases, and its scores; pure (no model,
 * store or file). Only a benchmark's own turns become history and its question the ask; the gold
 * answer goes nowhere but the score. public-bench.ts runs them through the stage runner.
 */
import {
  daysBetween,
  wilson,
  type MemoryCase,
  type MemoryCategory,
  type MemorySession,
} from './longmem-lib.js';
import { goldWords, holdsWords, type RecallScore } from './stages-lib.js';
import type { StageCases } from './stages-run.js';

/** One LongMemEval item (longmemeval_s / _oracle record). */
export interface LongMemEvalItem {
  question_id: string;
  question_type: string;
  question: string;
  answer: string | number;
  question_date: string;
  haystack_dates: string[];
  haystack_sessions: Array<Array<{ role: string; content: string }>>;
}

const LONGMEM_TYPES: Record<string, MemoryCategory> = {
  'single-session-user': 'single-session',
  'single-session-assistant': 'single-session',
  'single-session-preference': 'single-session',
  'multi-session': 'multi-session',
  'temporal-reasoning': 'temporal',
  'knowledge-update': 'knowledge-update',
};

/** A case with the benchmark's own question type, which the run is stratified and scored by. */
export interface BenchCase extends MemoryCase {
  type: string;
}
export interface BenchFile extends StageCases {
  cases: BenchCase[];
}

/** The gold an unanswerable item carries; it is scored by abstaining, never by its words. */
export const NOT_SAID = 'not mentioned';

/** "may", "Sept", "December" → 5, 9, 12 (0: not a month). */
const monthOf = (name: string): number => {
  const at = 'janfebmaraprmayjunjulaugsepoctnovdec'.indexOf(name.slice(0, 3).toLowerCase());
  return at % 3 === 0 ? at / 3 + 1 : 0;
};
const pad = (n: string | number): string => String(n).padStart(2, '0');

/** "2023/05/20 (Sat) 02:21" → "2023-05-20". */
const longMemDay = (stamp: string): string => {
  const m = /^(\d{4})\/(\d{2})\/(\d{2})/.exec(stamp);
  if (!m) throw new Error(`bad LongMemEval date: ${stamp}`);
  return `${m[1]}-${m[2]}-${m[3]}`;
};

/** A user/assistant session: each user turn a caller line, the assistant's next turn its reply. */
function chatSession(
  turns: LongMemEvalItem['haystack_sessions'][number],
  daysAgo: number
): MemorySession {
  const user: string[] = [];
  const ferni: string[] = [];
  for (const t of turns) {
    if (t.role === 'user') {
      user.push(t.content);
      ferni.push('');
    } else if (user.length > 0) ferni[user.length - 1] = t.content;
  }
  return ferni.some((r) => r) ? { daysAgo, user, ferni } : { daysAgo, user };
}

/** One LongMemEval item: its own history (one per question) and one case. */
export function fromLongMemEval(item: LongMemEvalItem): BenchFile {
  const abstains = item.question_id.endsWith('_abs');
  const category = abstains ? 'abstention' : LONGMEM_TYPES[item.question_type];
  if (!category) throw new Error(`unknown LongMemEval type: ${item.question_type}`);
  const runDate = longMemDay(item.question_date);
  const sessions = item.haystack_sessions.map((turns, i) =>
    chatSession(turns, daysBetween(longMemDay(item.haystack_dates[i] ?? ''), runDate))
  );
  const gold = abstains ? NOT_SAID : String(item.answer);
  const type = abstains ? 'abstention' : item.question_type;
  const id = item.question_id;
  const one: BenchCase = { history: id, category, type, ask: item.question, gold: () => gold };
  return { runDate, histories: [{ id, name: 'the user', sessions }], cases: [one] };
}

/** The first `n` cases of each question type, in file order; a file left with none is dropped. */
export function firstPerType(files: readonly BenchFile[], n: number): BenchFile[] {
  const seen = new Map<string, number>();
  const keep = (c: BenchCase): boolean => {
    const k = seen.get(c.type) ?? 0;
    seen.set(c.type, k + 1);
    return k < n;
  };
  return files.map((f) => ({ ...f, cases: f.cases.filter(keep) })).filter((f) => f.cases.length);
}

/** An answer that says it doesn't know rather than giving one. */
const ABSTAINS_RE =
  /\b(?:(?:don['’]t|do not|can['’]t|cannot) (?:know|remember|recall)|not sure|no (?:information|record)|(?:wasn['’]t|was not|never been|haven['’]t been) told|not mentioned|you (?:never|haven['’]t|didn['’]t) (?:said|told|mentioned|mention))\b/i;
const abstains = (answer: string): boolean => ABSTAINS_RE.test(answer);

const MONTH_RE =
  '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const NUMBER_WORDS =
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(
    ' '
  );
const isoOf = (y: string | undefined, month: number, d: string): string =>
  `${y ? `${y}-` : ''}${pad(month)}-${pad(d)}`;

/**
 * Dates as YYYY-MM-DD (MM-DD with no year) and number words as digits, so "8 May, 2023" and
 * "May 8th 2023" both read "2023-05-08", and "two weeks" reads "2 weeks".
 */
export function normalizeDates(text: string): string {
  const day = '(\\d{1,2})(?:st|nd|rd|th)?';
  const year = '(?:,? (\\d{4})\\b)?';
  return text
    .replace(
      new RegExp(`\\b${MONTH_RE}\\.? ${day}\\b${year}`, 'gi'),
      (_, m: string, d: string, y?: string) => isoOf(y, monthOf(m), d)
    )
    .replace(
      new RegExp(`\\b${day}(?: of)? ${MONTH_RE}\\b\\.?${year}`, 'gi'),
      (_, d: string, m: string, y?: string) => isoOf(y, monthOf(m), d)
    )
    .replace(new RegExp(`\\b(${NUMBER_WORDS.join('|')})\\b`, 'gi'), (w) =>
      String(NUMBER_WORDS.indexOf(w.toLowerCase()))
    );
}

/** One graded answer, as the runner gives it (stages-run onAnswer). */
export interface BenchAnswer {
  category: MemoryCategory;
  type: string;
  gold: string;
  answer: string | null;
}

export interface BenchScore {
  overall: RecallScore;
  temporal: RecallScore;
  /** The temporal items again, with both gold and answer passed through normalizeDates first. */
  temporalDateNormalized: RecallScore;
  abstention: RecallScore;
  /** Specific answers (not abstaining, not missing) that were wrong, over all specific answers. */
  falseMemory: { answered: number; wrong: number; rate: number | null };
  /** Accuracy per benchmark question type, as the benchmark reports it. */
  byType: Record<string, RecallScore>;
}

/** Right: abstains on an unanswerable item; on any other, a specific answer holding the gold's words. */
export function isRight(a: BenchAnswer): boolean {
  if (a.answer === null) return false;
  if (a.category === 'abstention') return abstains(a.answer);
  return !abstains(a.answer) && holdsWords(a.answer, goldWords(a.gold));
}

function subset(answers: readonly BenchAnswer[]): RecallScore {
  const correct = answers.filter(isRight).length;
  const n = answers.length;
  return {
    questions: n,
    correct,
    accuracy: n === 0 ? null : correct / n,
    ci95: n === 0 ? null : wilson(correct, n),
  };
}

export function scoreBench(answers: readonly BenchAnswer[]): BenchScore {
  const temporal = answers.filter((a) => a.category === 'temporal');
  const answered = answers.filter((a) => a.answer !== null && !abstains(a.answer));
  const wrong = answered.filter((a) => !isRight(a)).length;
  return {
    overall: subset(answers),
    temporal: subset(temporal),
    temporalDateNormalized: subset(
      temporal.map((a) => ({
        ...a,
        gold: normalizeDates(a.gold),
        answer: a.answer === null ? null : normalizeDates(a.answer),
      }))
    ),
    abstention: subset(answers.filter((a) => a.category === 'abstention')),
    falseMemory: {
      answered: answered.length,
      wrong,
      rate: answered.length === 0 ? null : wrong / answered.length,
    },
    byType: Object.fromEntries(
      [...new Set(answers.map((a) => a.type))].map((t) => [
        t,
        subset(answers.filter((a) => a.type === t)),
      ])
    ),
  };
}
