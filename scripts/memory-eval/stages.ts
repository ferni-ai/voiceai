#!/usr/bin/env tsx
/**
 * Memory stage scores (#4665), offline: `pnpm eval:memory` prints one JSON line per stage
 * (extraction, update, then recall for ours and both baselines) over the stage case files.
 *
 *   pnpm eval:memory [--cases a.json --cases b.json] [--replies recorded.json] [--budget 2000]
 *
 * Ferni's real write path (worker-write factWriter), supersession (FACT_SUPERSESSION, as the
 * environment sets it) and recall hook (createMemoryRecall, word overlap) answer through one
 * provider. --replies gives recorded replies by prompt key (stages-lib recordedProvider); a prompt
 * with none exits 1. Without it every model call gets no reply: the stub run checks the wiring and
 * scores nothing real. No network and no store either way.
 */
// First, so the log level is set before any module that logs is loaded.
import './quiet-logs.js';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMemoryRecall } from '../../src/agents/multi-agent/memory-recall-hook.js';
import {
  factSupersessionEnabled,
  supersedeNewFacts,
} from '../../src/memory/dynamic/fact-supersession.js';
import { parseCaseFile } from './longmem-lib.js';
import { recordedProvider } from './stages-lib.js';
import { mapSupersessionStore, runStages, type StageDeps } from './stages-run.js';
import { factWriter, type ModelProvider } from './worker-write.js';

const STAGE_CASES = join(dirname(fileURLToPath(import.meta.url)), 'stage-cases');

const flags = (argv: readonly string[], name: string): string[] =>
  argv.flatMap((a, i) => {
    const value = argv[i + 1];
    return a === name && value ? [value] : [];
  });

/** --cases, each given; none: every .json in stage-cases/, in name order. */
function caseFiles(argv: readonly string[]): string[] {
  const given = flags(argv, '--cases');
  if (given.length > 0) return given;
  const found = existsSync(STAGE_CASES)
    ? readdirSync(STAGE_CASES).filter((f) => f.endsWith('.json'))
    : [];
  if (found.length === 0)
    throw new Error(`no case files: pass --cases, or add ${STAGE_CASES}/*.json`);
  return found.sort().map((f) => join(STAGE_CASES, f));
}

function providerOf(argv: readonly string[]): {
  model: ModelProvider;
  unrecorded: () => number;
} {
  const [file] = flags(argv, '--replies');
  if (!file) return { model: () => Promise.resolve(null), unrecorded: () => 0 };
  return recordedProvider(JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>);
}

function depsOf(model: ModelProvider, budget: number): StageDeps {
  const noLedger = { save: async () => undefined, recent: async () => [] };
  return {
    model,
    budget,
    writer: (userId, facts) => factWriter(userId, facts, model),
    ...(factSupersessionEnabled() && {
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

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const budget = Number(flags(argv, '--budget')[0] ?? 2000);
  if (!Number.isInteger(budget) || budget <= 0) throw new Error('--budget takes a whole number');
  const files = caseFiles(argv).map((f) => parseCaseFile(JSON.parse(readFileSync(f, 'utf8'))));
  const { model, unrecorded } = providerOf(argv);
  for (const line of await runStages(files, depsOf(model, budget))) {
    console.log(JSON.stringify(line));
  }
  if (!flags(argv, '--replies').length) {
    console.error('stub provider: no model replies, so these scores check the wiring only');
  } else if (unrecorded() > 0) {
    console.error(`${unrecorded()} prompts had no recorded reply: the run is incomplete`);
    process.exitCode = 1;
  }
}

// Exit explicitly: the memory modules leave timers open, so the process would otherwise not end.
main().then(
  () => process.exit(),
  (error: unknown) => {
    console.error(String(error));
    process.exit(1);
  }
);
