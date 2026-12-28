/**
 * Ferni's real memory paths, wired as the stage runner's deps (stages-run.ts StageDeps): the
 * extraction worker's write path (worker-write factWriter), supersession when FACT_SUPERSESSION
 * is on, and the recall hook (createMemoryRecall, word overlap only). Every model call goes to
 * the one provider given, and facts stay in memory: no store and no network.
 *
 * Also the flags and model provider a stage CLI takes (stages.ts, public-bench.ts).
 *
 * Apart from stages.ts so another runner can reuse the same wiring without running the CLI.
 */
import { readFileSync } from 'node:fs';
import { createMemoryRecall } from '../../src/agents/multi-agent/memory-recall-hook.js';
import { getExtractionModel } from '../../src/config/gemini-config.js';
import {
  factSupersessionEnabled,
  supersedeNewFacts,
} from '../../src/memory/dynamic/fact-supersession.js';
import { callLLM } from '../../src/services/llm-utils.js';
import { assertVertexOnly } from './real-data.js';
import { recordedProvider } from './stages-lib.js';
import { mapSupersessionStore, type StageDeps } from './stages-run.js';
import { factWriter, type ModelProvider } from './worker-write.js';

/** Every value given after `name` in `argv`, in order. */
export const flags = (argv: readonly string[], name: string): string[] =>
  argv.flatMap((a, i) => {
    const value = argv[i + 1];
    return a === name && value ? [value] : [];
  });

/** The one value given after `name`, if any; given twice, it throws rather than pick one. */
export function flag(argv: readonly string[], name: string): string | undefined {
  const values = flags(argv, name);
  if (values.length > 1) throw new Error(`pass ${name} once`);
  return values[0];
}

export interface RunProvider {
  model: ModelProvider;
  /** Model calls that got no reply: unrecorded prompts, or live calls that failed. */
  unrecorded: () => number;
  source: 'stub' | 'recorded' | 'live';
  modelId?: string;
}

const LIVE = { temperature: 0, maxTokens: 2000, timeout: 60_000, retry429: true } as const;

/**
 * --replies <file>: recorded replies. --live: every call to the extraction model on Vertex AI at
 * temperature 0, and nowhere else (assertVertexOnly refuses a run that could fall back). Neither:
 * the stub, which answers nothing.
 */
export function providerOf(argv: readonly string[], env = process.env): RunProvider {
  const file = flag(argv, '--replies');
  const live = argv.includes('--live');
  if (live && file) throw new Error('pass one of --live or --replies');
  if (file) {
    const replies = JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>;
    return { ...recordedProvider(replies), source: 'recorded' };
  }
  if (!live) return { model: () => Promise.resolve(null), unrecorded: () => 0, source: 'stub' };
  assertVertexOnly(env);
  let failed = 0;
  return {
    model: async (prompt) => {
      const reply = await callLLM(prompt, LIVE);
      if (reply === null) failed += 1;
      return reply;
    },
    unrecorded: () => failed,
    source: 'live',
    modelId: getExtractionModel(),
  };
}

/** The deps for one run: `budget` characters per baseline note, supersession as `env` sets it. */
export function depsOf(
  model: ModelProvider,
  budget: number,
  env: Record<string, string | undefined> = process.env,
  opts: { semantic?: boolean } = {}
): StageDeps {
  const noLedger = { save: async () => undefined, recent: async () => [] };
  const semantic = opts.semantic ?? env.SEMANTIC_RECALL === 'on';
  return {
    model,
    budget,
    writer: (userId, facts) => factWriter(userId, facts, model),
    ...(factSupersessionEnabled(env) && {
      supersede: async (userId, facts, sessionAt) => {
        const store = mapSupersessionStore(facts);
        await supersedeNewFacts(userId, {
          store,
          llm: model,
          since: sessionAt,
          now: sessionAt,
        });
      },
    }),
    recallNote: async (history, facts, ask) => {
      const recall = createMemoryRecall({
        userId: `memeval-${history.id}`,
        userName: history.name,
        store: {
          facts: async () => [...facts.values()],
          summaries: async () => [],
        },
        ledgerStore: noLedger,
        checkIns: async () => [],
        semantic,
      });
      await recall.ready;
      return recall.noteFor(ask);
    },
  };
}
