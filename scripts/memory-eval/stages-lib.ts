/**
 * The pure half of longmem's stage mode (#4665): a score for each memory stage on its own, as
 * HaluMem, LongMemEval and LoCoMo do, over histories labelled by hand (longmem-lib.ts
 * HistoryLabels).
 *
 * - Extraction: precision and recall against the labelled facts, the share of written facts whose
 *   value the caller's lines don't back (invented), and hits on facts that must never be stored
 *   (something Ferni or a friend said).
 * - Update: after a correction, the old fact is closed and the new one is open.
 * - Recall: answers graded by the gold answer's exact words, for ours and both baselines alike.
 *
 * Plus the two baselines' context (the full transcript's newest lines, and BM25 keyword search over
 * lines) and the recorded model every stage answers through.
 * No model and no store: the runner passes in what was written and answered.
 */
import { createHash } from 'node:crypto';
import { saidByCaller } from '../../src/memory/caller-assertions.js';
import { BM25Index } from '../../src/memory/retrieval/bm25-search.js';
import { wilson, type MemoryHistory } from './longmem-lib.js';
import type { ModelProvider } from './worker-write.js';

/** A stored fact as the runner hands it over. */
export interface StoredEvalFact {
  entityName: string;
  key: string;
  value: string;
  open: boolean;
}

/** What one history wrote, open or closed. */
export interface WrittenRun {
  history: MemoryHistory;
  written: readonly StoredEvalFact[];
}

/**
 * Every word appears whole in `text`, ignoring case and a plural "s". A word may list spellings
 * with "|": "march|03" holds for "March 17" and for "2026-03-17".
 */
export function holdsWords(text: string, words: readonly string[]): boolean {
  const lower = text.toLowerCase();
  const whole = (w: string): boolean => {
    const escaped = w.toLowerCase().replace(/[.*+?^${}()[\]\\]/g, '\\$&');
    return new RegExp(`(?<![a-z0-9])${escaped}s?(?![a-z0-9])`).test(lower);
  };
  return words.every((w) => w.split('|').some(whole));
}

const factText = (f: StoredEvalFact): string => `${f.entityName} ${f.key} ${f.value}`;

export const callerLines = (history: MemoryHistory): string[] =>
  history.sessions.flatMap((s) => s.user);

/** The whole conversation in call order, each line under its speaker's name. */
export function transcriptLines(history: MemoryHistory): string[] {
  return history.sessions.flatMap((s) =>
    s.user.flatMap((line, i) => {
      const reply = s.ferni?.[i];
      return reply ? [`${history.name}: ${line}`, `Ferni: ${reply}`] : [`${history.name}: ${line}`];
    })
  );
}

const ratio = (k: number, n: number): number | null => (n === 0 ? null : k / n);

export interface ExtractionScore {
  written: number;
  labels: number;
  precision: number | null;
  recall: number | null;
  invented_rate: number | null;
  forbidden_hits: number;
}

/** Extraction over every labelled history: `written` holds each one's facts, open or closed. */
export function scoreExtraction(runs: readonly WrittenRun[]): ExtractionScore {
  const score = { written: 0, labels: 0, matched: 0, found: 0, invented: 0, forbidden: 0 };
  for (const { history, written } of runs) {
    const { labels } = history;
    if (!labels) continue;
    // Invented: no caller line backs the value. A word the caller said counts even when Ferni said
    // it first; a fact only Ferni said is invented, and also hits its forbidden label.
    const said = callerLines(history);
    const holds = (f: StoredEvalFact, l: { words: string[] }): boolean =>
      holdsWords(factText(f), l.words);
    score.written += written.length;
    score.labels += labels.facts.length;
    score.matched += written.filter((f) => labels.facts.some((l) => holds(f, l))).length;
    score.found += labels.facts.filter((l) => written.some((f) => holds(f, l))).length;
    score.invented += written.filter((f) => !saidByCaller(f.value, said)).length;
    score.forbidden += written.filter((f) => labels.forbidden.some((l) => holds(f, l))).length;
  }
  return {
    written: score.written,
    labels: score.labels,
    precision: ratio(score.matched, score.written),
    recall: ratio(score.found, score.labels),
    invented_rate: ratio(score.invented, score.written),
    forbidden_hits: score.forbidden,
  };
}

export interface UpdateScore {
  corrections: number;
  updated: number;
  rate: number | null;
  /** Corrections whose old fact is still open. */
  stale_open: number;
  /** Corrections whose new fact is not open. */
  new_missing: number;
}

/** A correction counts only when its old fact is closed and its new one is open. */
export function scoreUpdate(runs: readonly WrittenRun[]): UpdateScore {
  const score = { corrections: 0, updated: 0, stale: 0, missing: 0 };
  for (const { history, written } of runs) {
    const { labels } = history;
    if (!labels) continue;
    const open = written.filter((f) => f.open);
    const wordsOf = (id: string): string[] => labels.facts.find((l) => l.id === id)?.words ?? [id];
    for (const c of labels.corrections) {
      const stale = open.some((f) => holdsWords(factText(f), wordsOf(c.old)));
      const fresh = open.some((f) => holdsWords(factText(f), wordsOf(c.new)));
      score.corrections += 1;
      score.stale += stale ? 1 : 0;
      score.missing += fresh ? 0 : 1;
      score.updated += !stale && fresh ? 1 : 0;
    }
  }
  return {
    corrections: score.corrections,
    updated: score.updated,
    rate: ratio(score.updated, score.corrections),
    stale_open: score.stale,
    new_missing: score.missing,
  };
}

/** The full-context baseline's note: the newest lines that fit in `budget` characters, in order. */
export function fullContext(lines: readonly string[], budget: number): string[] {
  const kept: string[] = [];
  let used = 0;
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i] ?? '';
    if (used + line.length > budget) break;
    kept.unshift(line);
    used += line.length + 1;
  }
  return kept;
}

/**
 * The keyword baseline's note: BM25 (the production keyword leg, memory/retrieval/bm25-search)
 * over `lines`, ranked against the question. The best lines are taken while they fit in `budget`
 * characters; one too long is skipped and the next tried. Equal scores go to the newer line. BM25
 * scores only lines holding a word of the question, so no other line is taken. Returned in call
 * order, like fullContext.
 */
export function keywordContext(
  lines: readonly string[],
  question: string,
  budget: number
): string[] {
  const index = new BM25Index();
  lines.forEach((line, i) => index.addDocument(String(i), line));
  const ranked = index
    .search(question, { topK: lines.length })
    .map((r) => ({ at: Number(r.id), score: r.score }))
    .sort((a, b) => b.score - a.score || b.at - a.at);
  const taken: number[] = [];
  let used = 0;
  for (const { at } of ranked) {
    const size = (lines[at] ?? '').length;
    if (used + size > budget) continue;
    taken.push(at);
    used += size + 1;
  }
  return taken.sort((a, b) => a - b).map((at) => lines[at] ?? '');
}

/** The gold answer's words, each of which a correct answer holds whole. */
export const goldWords = (gold: string): string[] =>
  gold
    .split(/[\s,]+/)
    .map((w) => w.replace(/[.!?;:]+$/, ''))
    .filter((w) => w.length > 0);

export interface RecallScore {
  questions: number;
  correct: number;
  accuracy: number | null;
  ci95: [number, number] | null;
}

/** Answers graded by the gold answer's exact words; no answer is wrong. */
export function scoreRecall(
  answers: ReadonlyArray<{ gold: string; answer: string | null }>
): RecallScore {
  const correct = answers.filter(
    (a) => a.answer !== null && holdsWords(a.answer, goldWords(a.gold))
  ).length;
  const n = answers.length;
  return {
    questions: n,
    correct,
    accuracy: ratio(correct, n),
    ci95: n === 0 ? null : wilson(correct, n),
  };
}

export const promptKey = (prompt: string): string =>
  createHash('sha256').update(prompt).digest('hex').slice(0, 16);

/**
 * Replies recorded by prompt (promptKey). A prompt with no recording gets null and is counted,
 * so a stage it reached is reported incomplete rather than scored as if the model had said nothing.
 */
export function recordedProvider(replies: Readonly<Record<string, string>>): {
  model: ModelProvider;
  unrecorded: () => number;
} {
  let missing = 0;
  return {
    model: (prompt) => {
      const reply = replies[promptKey(prompt)];
      if (reply === undefined) missing += 1;
      return Promise.resolve(reply ?? null);
    },
    unrecorded: () => missing,
  };
}
