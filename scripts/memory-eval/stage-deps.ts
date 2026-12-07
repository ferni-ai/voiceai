/**
 * Ferni's real memory paths, wired as the stage runner's deps (stages-run.ts StageDeps): the
 * extraction worker's write path (worker-write factWriter), supersession when FACT_SUPERSESSION
 * is on, and the recall hook (createMemoryRecall, word overlap only). Every model call goes to
 * the one provider given, and facts stay in memory: no store and no network.
 *
 * Apart from stages.ts so another runner can reuse the same wiring without running the CLI.
 */
import { createMemoryRecall } from '../../src/agents/multi-agent/memory-recall-hook.js';
import {
  factSupersessionEnabled,
  supersedeNewFacts,
} from '../../src/memory/dynamic/fact-supersession.js';
import { mapSupersessionStore, type StageDeps } from './stages-run.js';
import { factWriter, type ModelProvider } from './worker-write.js';

/** The deps for one run: `budget` characters per baseline note, supersession as `env` sets it. */
export function depsOf(
  model: ModelProvider,
  budget: number,
  env: Record<string, string | undefined> = process.env
): StageDeps {
  const noLedger = { save: async () => undefined, recent: async () => [] };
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
        semantic: false,
      });
      await recall.ready;
      return recall.noteFor(ask);
    },
  };
}
