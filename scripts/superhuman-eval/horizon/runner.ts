#!/usr/bin/env npx tsx
/**
 * Pluggable Frontier Horizon evaluation harness orchestrator and CLI for
 * suites S6, S7a, S7b, and S8.
 *
 * Usage:
 *   npx tsx scripts/superhuman-eval/horizon/runner.ts \
 *     [--suite S6|S7a|S7b|S8|all] [--mode dry-run|strict] \
 *     [--targets evals/baselines/horizon-targets.json] [--out path.json] [--json]
 */

import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { assertFictionalFixtures, getHorizonFixtures } from './fixtures.js';
import { createScaffoldAdapter } from './scaffold-adapters.js';
import {
  evaluateSuiteAgainstTargets,
  loadHorizonTargets,
  validateHorizonTargets,
} from './targets.js';
import { HORIZON_SUITE_IDS } from './types.js';

import type {
  CrossFamilyJudge,
  HorizonEvalReport,
  HorizonFixture,
  HorizonRunMode,
  HorizonSuiteAdapter,
  HorizonSuiteExecutionInput,
  HorizonSuiteId,
  HorizonSuiteReport,
  ModelFamily,
} from './types.js';

export { evaluateSuiteAgainstTargets, loadHorizonTargets, validateHorizonTargets };

export interface RunHorizonEvalOptions {
  readonly suite?: HorizonSuiteId | 'all';
  readonly mode?: HorizonRunMode;
  readonly targetsPath?: string;
  readonly outPath?: string;
  readonly subjectModelFamily?: ModelFamily;
  readonly judge?: CrossFamilyJudge;
  readonly fixtures?: readonly HorizonFixture[];
  readonly adapters?: Readonly<Partial<Record<HorizonSuiteId, HorizonSuiteAdapter>>>;
}

interface ParsedCliArgs {
  readonly suite: HorizonSuiteId | 'all';
  readonly mode: HorizonRunMode;
  readonly targetsPath: string;
  readonly outPath?: string;
  readonly json: boolean;
}

const DEFAULT_TARGETS_PATH = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../evals/baselines/horizon-targets.json'
);

const suiteRegistry = new Map<HorizonSuiteId, HorizonSuiteAdapter>();

export function registerSuite(adapter: HorizonSuiteAdapter): void {
  suiteRegistry.set(adapter.suiteId, adapter);
}

export function resetSuiteRegistry(): void {
  suiteRegistry.clear();
}

function resolveAdapter(
  suiteId: HorizonSuiteId,
  overrides?: Readonly<Partial<Record<HorizonSuiteId, HorizonSuiteAdapter>>>
): HorizonSuiteAdapter {
  return overrides?.[suiteId] ?? suiteRegistry.get(suiteId) ?? createScaffoldAdapter(suiteId);
}

function isHorizonSuiteId(value: string): value is HorizonSuiteId {
  return (HORIZON_SUITE_IDS as readonly string[]).includes(value);
}

function writeJsonAtomically(outPath: string, payload: HorizonEvalReport): void {
  const resolvedOut = resolve(outPath);
  mkdirSync(dirname(resolvedOut), { recursive: true });
  const tempPath = `${resolvedOut}.${process.pid}.${Date.now()}.tmp`;
  try {
    writeFileSync(tempPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
    renameSync(tempPath, resolvedOut);
  } catch (error: unknown) {
    rmSync(tempPath, { force: true });
    throw error;
  }
}

async function executeSingleSuite(
  suiteId: HorizonSuiteId,
  adapter: HorizonSuiteAdapter,
  input: HorizonSuiteExecutionInput,
  targets: ReturnType<typeof loadHorizonTargets>
): Promise<HorizonSuiteReport> {
  const startedAt = performance.now();
  const elapsed = (): number => Math.max(0, Math.round(performance.now() - startedAt));
  try {
    const raw = await adapter.run(input);
    const thresholdChecks = evaluateSuiteAgainstTargets(suiteId, raw.metrics, targets);
    const failureReasons: string[] = [];
    for (const check of thresholdChecks) {
      if (!check.passed) {
        failureReasons.push(check.detail);
      }
    }
    if (raw.judgeFailures > 0) {
      failureReasons.push(`${raw.judgeFailures} cross-family judge verification failure(s)`);
    }
    for (const item of raw.cases) {
      if (!item.passed) {
        failureReasons.push(
          `case ${item.caseId} failed: ${item.failureReasons.join(', ') || 'unspecified failure'}`
        );
      }
    }
    return {
      suiteId,
      adapterName: raw.adapterName,
      passed: failureReasons.length === 0,
      metrics: raw.metrics,
      thresholdChecks,
      cases: raw.cases,
      judgeFailures: raw.judgeFailures,
      failureReasons,
      durationMs: elapsed(),
    };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      suiteId,
      adapterName: adapter.name,
      passed: false,
      metrics: {},
      thresholdChecks: evaluateSuiteAgainstTargets(suiteId, {}, targets),
      cases: [],
      judgeFailures: 0,
      failureReasons: [`adapter error: ${message}`],
      durationMs: elapsed(),
    };
  }
}

export async function runHorizonEval(
  options: RunHorizonEvalOptions = {}
): Promise<HorizonEvalReport> {
  const mode: HorizonRunMode = options.mode ?? 'dry-run';
  const suiteSelection = options.suite ?? 'all';
  const targetsPath = resolve(options.targetsPath ?? DEFAULT_TARGETS_PATH);
  const subjectModelFamily: ModelFamily = options.subjectModelFamily ?? 'scaffold-subject';

  const targets = loadHorizonTargets(targetsPath);
  const suitesToRun: readonly HorizonSuiteId[] =
    suiteSelection === 'all' ? HORIZON_SUITE_IDS : [suiteSelection];

  const allFixtures = options.fixtures ?? getHorizonFixtures();
  const relevantFixtures = allFixtures.filter((fixture) => suitesToRun.includes(fixture.suiteId));
  assertFictionalFixtures(relevantFixtures);

  const suiteReports = await Promise.all(
    suitesToRun.map(async (suiteId): Promise<HorizonSuiteReport> => {
      const suiteFixtures = relevantFixtures.filter((fixture) => fixture.suiteId === suiteId);
      const adapter = resolveAdapter(suiteId, options.adapters);
      return executeSingleSuite(
        suiteId,
        adapter,
        { mode, fixtures: suiteFixtures, subjectModelFamily, judge: options.judge },
        targets
      );
    })
  );

  const failureSummary = suiteReports.flatMap((suite) =>
    suite.failureReasons.map((reason) => `[${suite.suiteId}] ${reason}`)
  );

  const report: HorizonEvalReport = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    mode,
    targetsPath,
    passed: suiteReports.every((suite) => suite.passed),
    suitesRun: suitesToRun,
    suites: suiteReports,
    failureSummary,
  };

  if (options.outPath !== undefined) {
    writeJsonAtomically(options.outPath, report);
  }
  return report;
}

function readArgValue(argv: readonly string[], index: number, flag: string): string {
  const value = argv[index + 1];
  if (value === undefined || value.startsWith('--')) {
    throw new Error(`Missing value for CLI flag ${flag}`);
  }
  return value;
}

export function parseCliArgs(argv: readonly string[]): ParsedCliArgs {
  let suite: HorizonSuiteId | 'all' = 'all';
  let mode: HorizonRunMode = 'dry-run';
  let targetsPath = DEFAULT_TARGETS_PATH;
  let outPath: string | undefined;
  let json = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--json') {
      json = true;
    } else if (arg === '--suite') {
      const value = readArgValue(argv, i, arg);
      if (value !== 'all' && !isHorizonSuiteId(value)) {
        throw new Error(`Invalid --suite value "${value}": expected S6, S7a, S7b, S8, or all`);
      }
      suite = value;
      i += 1;
    } else if (arg === '--mode') {
      const value = readArgValue(argv, i, arg);
      if (value !== 'dry-run' && value !== 'strict') {
        throw new Error(`Invalid --mode value "${value}": expected dry-run or strict`);
      }
      mode = value;
      i += 1;
    } else if (arg === '--targets') {
      targetsPath = resolve(readArgValue(argv, i, arg));
      i += 1;
    } else if (arg === '--out') {
      outPath = resolve(readArgValue(argv, i, arg));
      i += 1;
    } else {
      throw new Error(`Unknown CLI argument: ${arg ?? ''}`);
    }
  }
  return { suite, mode, targetsPath, outPath, json };
}

function formatHumanReport(report: HorizonEvalReport): string {
  const lines = [
    `Frontier Horizon Eval (${report.mode}) — ${report.passed ? 'PASS' : 'FAIL'}`,
    `Targets: ${report.targetsPath}`,
  ];
  for (const suite of report.suites) {
    lines.push(
      `  ${suite.passed ? 'PASS' : 'FAIL'} ${suite.suiteId} (${suite.adapterName}, ${suite.durationMs}ms)`
    );
    for (const check of suite.thresholdChecks) {
      lines.push(`    - ${check.passed ? 'OK' : 'BREACH'}: ${check.detail}`);
    }
    for (const reason of suite.failureReasons) {
      lines.push(`    ! ${reason}`);
    }
  }
  return `${lines.join('\n')}\n`;
}

async function main(): Promise<void> {
  try {
    const args = parseCliArgs(process.argv.slice(2));
    const report = await runHorizonEval({
      suite: args.suite,
      mode: args.mode,
      targetsPath: args.targetsPath,
      outPath: args.outPath,
    });
    const output = args.json ? `${JSON.stringify(report, null, 2)}\n` : formatHumanReport(report);
    process.stdout.write(output);
    if (!report.passed) {
      process.exitCode = 1;
    }
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`Horizon eval failed: ${message}\n`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void main();
}
