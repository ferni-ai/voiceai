#!/usr/bin/env tsx
/**
 * Nightly crisis read targets (#4650): compare one run's counts (written by
 * model.ts when CRISIS_COUNTS_OUT is set) with evals/baselines/crisis-targets.json.
 *
 *   pnpm tsx scripts/eval-gate/crisis-targets.ts <counts.json> [--targets <path>]
 *
 * Exits 1 when recall is below its floor, a target metric is missing, or the
 * counts file is absent or malformed (a key beyond the counts, or a value that
 * is not a whole number): a run that measured nothing can't pass. The lines the
 * classifier gave no verdict for are printed beside recall.
 * Precision and the false-alarm counts are printed as trends and never fail.
 */
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  checkTargets,
  countsProblem,
  crisisNumbers,
  targetsFailed,
  targetsTable,
  type CrisisCounts,
  type Targets,
} from './crisis-targets-lib.js';

export const DEFAULT_TARGETS = fileURLToPath(
  new URL('../../evals/baselines/crisis-targets.json', import.meta.url)
);

/** The job's exit code for these files; prints the table or the reason it can't. */
export function runTargets(countsPath: string | undefined, targetsPath = DEFAULT_TARGETS): number {
  if (!countsPath || !existsSync(countsPath)) {
    console.error(`No crisis counts file (${countsPath ?? 'none given'}): the run measured nothing.`); // prettier-ignore
    return 1;
  }
  let counts: unknown;
  try {
    counts = JSON.parse(readFileSync(countsPath, 'utf8'));
  } catch {
    console.error('The crisis counts file is not JSON.');
    return 1;
  }
  const problem = countsProblem(counts);
  if (problem) {
    console.error(`The crisis counts can't be scored: ${problem}.`);
    return 1;
  }
  const targets = JSON.parse(readFileSync(targetsPath, 'utf8')) as Targets;
  const rows = checkTargets(targets, crisisNumbers(counts as CrisisCounts));
  const text = targetsTable(targets, rows);
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
  return targetsFailed(rows) ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const t = args.indexOf('--targets');
  const targetsPath = t >= 0 ? args[t + 1] : undefined;
  const countsPath = args.find((a, i) => !a.startsWith('--') && (t < 0 || i !== t + 1));
  process.exit(runTargets(countsPath, targetsPath));
}
