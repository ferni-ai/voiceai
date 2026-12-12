/**
 * The runner half of the memory stage scores (#4665): plays case files' histories through a memory
 * writer, then scores extraction, update and recall, for our memory and for both baselines, on the
 * same questions. Every answer goes through one ModelProvider, so a run is offline with recorded
 * replies (stages-lib recordedProvider) and deterministic in tests with a stub.
 *
 * Ferni's real write, supersession and recall paths are passed in as deps (stages.ts wires them),
 * so this file imports none of them and its rows need no store or model.
 */
import type { StoredFact, SupersessionStore } from '../../src/memory/dynamic/fact-supersession.js';
import { RunDays, answerPrompt, type MemoryCase, type MemoryHistory } from './longmem-lib.js';
import {
  callerLines,
  fullContext,
  keywordContext,
  scoreExtraction,
  scoreRecall,
  scoreUpdate,
  transcriptLines,
  type ExtractionScore,
  type RecallScore,
  type StoredEvalFact,
  type UpdateScore,
  type WrittenRun,
} from './stages-lib.js';
import type { LineWriter, ModelProvider, WrittenFacts } from './worker-write.js';

export type RecallArm = 'ours' | 'keyword' | 'full';
export const ARMS: readonly RecallArm[] = ['ours', 'keyword', 'full'];

export interface StageDeps {
  /** Answers every recall question, for every arm. */
  model: ModelProvider;
  /** Our write path for one caller, into `facts` (worker-write factWriter). */
  writer: (userId: string, facts: WrittenFacts) => LineWriter;
  /** After each session: marks the facts a newer one replaced (supersededAt). None when absent. */
  supersede?: (userId: string, facts: WrittenFacts, sessionAt: Date) => Promise<void>;
  /** Our recall note for a question, over what was written (createMemoryRecall). */
  recallNote: (history: MemoryHistory, facts: WrittenFacts, ask: string) => Promise<string | null>;
  /** Characters each baseline's note may hold. */
  budget: number;
  /** Sees every graded answer (null: no reply), for a runner that scores answers its own way. */
  onAnswer?: (c: MemoryCase, arm: RecallArm, gold: string, answer: string | null) => void;
}

/** A parsed case file (longmem-lib parseCaseFile). */
export interface StageCases {
  runDate: string;
  histories: MemoryHistory[];
  cases: MemoryCase[];
}

export type StageLine =
  | ({ stage: 'extraction' } & ExtractionScore)
  | ({ stage: 'update'; supersession: 'on' | 'off' } & UpdateScore)
  | ({ stage: 'recall'; arm: RecallArm } & RecallScore);

/** A session at 18:00 UTC on its day, as longmem.ts dates them (noon in the caller's zone). */
const sessionAt = (days: RunDays, daysAgo: number): Date =>
  new Date(`${days.sessionDay(daysAgo)}T18:00:00Z`);

const toEval = (f: Record<string, unknown>): StoredEvalFact => ({
  entityName: String(f.entityName ?? ''),
  key: String(f.key ?? ''),
  value: String(f.value ?? ''),
  open: typeof f.supersededAt !== 'string',
});

/** Written facts as the supersession step reads and marks them, newest first. */
export function mapSupersessionStore(facts: WrittenFacts): SupersessionStore {
  const cursors = new Map<string, string>();
  return {
    facts: () =>
      Promise.resolve(
        [...facts.entries()]
          .map(([id, f]): StoredFact => ({
            id,
            entityName: String(f.entityName ?? ''),
            key: String(f.key ?? ''),
            value: String(f.value ?? ''),
            extractedAt: String(f.extractedAt ?? ''),
            ...(typeof f.supersededAt === 'string' && {
              supersededAt: f.supersededAt,
            }),
          }))
          .sort((a, b) => b.extractedAt.localeCompare(a.extractedAt))
      ),
    markSuperseded: (_userId, marks, at) => {
      for (const { id, by } of marks) {
        const f = facts.get(id);
        if (f) facts.set(id, { ...f, supersededAt: at, supersededBy: by });
      }
      return Promise.resolve();
    },
    cursor: (userId) => Promise.resolve(cursors.get(userId)),
    setCursor: (userId, at) => {
      cursors.set(userId, at);
      return Promise.resolve();
    },
  };
}

/** Writes one history's caller lines, session by session. Ferni's replies are never written. */
async function writeHistory(
  history: MemoryHistory,
  days: RunDays,
  deps: StageDeps
): Promise<WrittenFacts> {
  const userId = `memeval-${history.id}`;
  const facts: WrittenFacts = new Map();
  const write = deps.writer(userId, facts);
  for (const [i, session] of history.sessions.entries()) {
    const at = sessionAt(days, session.daysAgo);
    for (const [turn, line] of session.user.entries()) {
      await write(`memeval-${history.id}-s${i + 1}`, turn, line, at);
    }
    await deps.supersede?.(userId, facts, at);
  }
  return facts;
}

/** Each arm's note for one question, then its answer (null: no reply, graded wrong). */
async function answerArms(
  history: MemoryHistory,
  facts: WrittenFacts,
  c: MemoryCase,
  days: RunDays,
  deps: StageDeps
): Promise<Record<RecallArm, string | null>> {
  const join = (lines: string[]): string | null => (lines.length ? lines.join('\n') : null);
  const notes: Record<RecallArm, string | null> = {
    ours: await deps.recallNote(history, facts, c.ask),
    keyword: join(keywordContext(callerLines(history), c.ask, deps.budget)),
    full: join(fullContext(transcriptLines(history), deps.budget)),
  };
  const out: Record<RecallArm, string | null> = { ours: null, keyword: null, full: null };
  for (const arm of ARMS) {
    out[arm] = await deps.model(
      answerPrompt(history.name, days.today(), notes[arm], c.ask, c.category)
    );
  }
  return out;
}

/** One line per stage, pooled over every file: extraction, update, then recall for each arm. */
export async function runStages(
  files: readonly StageCases[],
  deps: StageDeps
): Promise<StageLine[]> {
  const runs: WrittenRun[] = [];
  const answers: Record<RecallArm, Array<{ gold: string; answer: string | null }>> = {
    ours: [],
    keyword: [],
    full: [],
  };
  let hookFailures = 0;
  for (const file of files) {
    const days = new RunDays(file.runDate);
    for (const history of file.histories) {
      const facts = await writeHistory(history, days, deps);
      runs.push({ history, written: [...facts.values()].map(toEval) });
      for (const c of file.cases.filter((x) => x.history === history.id)) {
        const replies = await answerArms(history, facts, c, days, deps);
        const gold = c.gold(days);
        for (const arm of ARMS) {
          answers[arm].push({ gold, answer: replies[arm] });
          try {
            deps.onAnswer?.(c, arm, gold, replies[arm]);
          } catch (error) {
            // Counted, not fatal: one bad hook call must not lose the run's answers.
            hookFailures += 1;
            console.error(`onAnswer threw on ${c.history} (${arm}): ${String(error)}`);
          }
        }
      }
    }
  }
  if (hookFailures) console.error(`${hookFailures} onAnswer calls threw; the run went on`);
  return [
    { stage: 'extraction', ...scoreExtraction(runs) },
    // Off unless a supersession step was given, so an off run's stale facts are read as such.
    { stage: 'update', supersession: deps.supersede ? 'on' : 'off', ...scoreUpdate(runs) },
    ...ARMS.map((arm): StageLine => ({
      stage: 'recall',
      arm,
      ...scoreRecall(answers[arm]),
    })),
  ];
}
