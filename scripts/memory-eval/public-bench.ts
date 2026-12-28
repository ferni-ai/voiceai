#!/usr/bin/env tsx
/**
 * A public memory benchmark through the stage runner, scored by exact gold words (public-bench-lib,
 * a lower bound on a judged score): one JSON line per recall arm, with what ran.
 *
 *   pnpm tsx scripts/memory-eval/public-bench.ts --longmemeval longmemeval_oracle.json
 *     [--per-type 10] [--replies r.json | --live] [--budget 2000]
 *
 * The file is read from disk, never committed. A call with no reply makes the run incomplete (exit 1).
 */
// First, so the log level is set before any module that logs is loaded.
import './quiet-logs-always.js';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import {
  firstPerType,
  fromLongMemEval,
  scoreBench,
  type BenchAnswer,
  type BenchCase,
  type BenchFile,
  type LongMemEvalItem,
} from './public-bench-lib.js';
import { depsOf, flag, providerOf } from './stage-deps.js';
import { ARMS, runStages, type RecallArm } from './stages-run.js';

const wholeNumber = (value: string | undefined, name: string): number | undefined => {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw new Error(`${name} takes a whole number`);
  return n;
};

/** The benchmark file named by --longmemeval, as stage cases. */
function benchOf(argv: readonly string[]): { file: string; sha256: string; cases: BenchFile[] } {
  const file = flag(argv, '--longmemeval');
  if (!file) throw new Error('pass --longmemeval <file>');
  const bytes = readFileSync(file);
  const raw = JSON.parse(bytes.toString('utf8')) as unknown;
  if (!Array.isArray(raw)) throw new Error(`${file}: expected a JSON array`);
  const cases = (raw as LongMemEvalItem[]).map(fromLongMemEval);
  return { file, sha256: createHash('sha256').update(bytes).digest('hex'), cases };
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const budget = wholeNumber(flag(argv, '--budget'), '--budget') ?? 2000;
  const perType = wholeNumber(flag(argv, '--per-type'), '--per-type');
  const semantic = argv.includes('--semantic');
  const bench = benchOf(argv);
  const files = perType === undefined ? bench.cases : firstPerType(bench.cases, perType);
  const provider = providerOf(argv);
  const answers: Record<RecallArm, BenchAnswer[]> = { ours: [], keyword: [], full: [] };
  await runStages(files, {
    ...depsOf(provider.model, budget, process.env, { semantic }),
    // The runner hands back the very cases it was given, so each is a BenchCase.
    onAnswer: (c, arm, gold, answer) =>
      answers[arm].push({ category: c.category, type: (c as BenchCase).type, gold, answer }),
  });
  const run = {
    file: basename(bench.file),
    sha256: bench.sha256,
    questions: answers.ours.length,
    model: provider.modelId ?? provider.source,
    date: new Date().toISOString().slice(0, 10),
  };
  for (const arm of ARMS) console.log(JSON.stringify({ arm, ...run, ...scoreBench(answers[arm]) }));
  if (provider.source === 'stub') {
    console.error('stub provider: no model replies, so these scores check the wiring only');
  } else if (provider.unrecorded() > 0) {
    console.error(`${provider.unrecorded()} model calls got no reply: the run is incomplete`);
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
