#!/usr/bin/env npx tsx
/**
 * Blocking Superhuman Frontier Eval Runner (Suites S1-S5).
 *
 * Executes all five frontier benchmark suites end-to-end against fictional
 * corpora and exits 0 only when every threshold passes; exits 1 if ANY
 * threshold regresses.
 *
 * Usage:
 *   pnpm eval:superhuman
 *   pnpm eval:superhuman --json
 *   pnpm eval:superhuman --suite=S1,S5
 *
 * @module superhuman-eval/runner
 */

import { pathToFileURL } from 'node:url';
import { runS1PresenceSuite, type S1Thresholds } from './s1-presence.js';
import { runS2VoiceAgencySuite, type S2Thresholds } from './s2-voice-agency.js';
import { runS3RelationalIntegritySuite, type S3Thresholds } from './s3-relational-integrity.js';
import { runS4BehavioralOutcomesSuite, type S4Thresholds } from './s4-behavioral-outcomes.js';
import { runS5VoiceSecuritySuite, type S5Thresholds } from './s5-voice-security.js';
import type { FrontierEvalReport, SuiteEvalResult, SuiteId } from './types.js';

export interface FrontierRunnerOptions {
  readonly suites?: readonly SuiteId[];
  readonly thresholds?: {
    readonly S1?: S1Thresholds;
    readonly S2?: S2Thresholds;
    readonly S3?: S3Thresholds;
    readonly S4?: S4Thresholds;
    readonly S5?: S5Thresholds;
  };
}

const ALL_SUITES: readonly SuiteId[] = ['S1', 'S2', 'S3', 'S4', 'S5'];

export async function runSuperhumanFrontierEvals(
  options: FrontierRunnerOptions = {}
): Promise<FrontierEvalReport> {
  const selected = new Set<SuiteId>(options.suites ?? ALL_SUITES);
  const results: SuiteEvalResult[] = [];

  if (selected.has('S1')) results.push(runS1PresenceSuite(options.thresholds?.S1));
  if (selected.has('S2')) results.push(await runS2VoiceAgencySuite(options.thresholds?.S2));
  if (selected.has('S3')) results.push(runS3RelationalIntegritySuite(options.thresholds?.S3));
  if (selected.has('S4')) results.push(runS4BehavioralOutcomesSuite(options.thresholds?.S4));
  if (selected.has('S5')) results.push(await runS5VoiceSecuritySuite(options.thresholds?.S5));

  const failedMetrics = results.flatMap((suite) =>
    suite.metrics
      .filter((metric) => !metric.passed)
      .map(
        (metric) =>
          `${suite.suiteId}:${metric.id} (${metric.value}${metric.unit} failed ${metric.comparator} ${metric.threshold}${metric.unit})`
      )
  );

  return {
    passed: failedMetrics.length === 0 && results.length > 0,
    generatedAtIso: new Date().toISOString(),
    suites: results,
    failedMetrics,
  };
}

function parseSuiteFilter(args: readonly string[]): SuiteId[] | undefined {
  const arg = args.find((a) => a.startsWith('--suite='));
  if (!arg) return undefined;
  const raw = arg.slice('--suite='.length).toUpperCase().split(',').filter(Boolean);
  const valid = raw.filter((id): id is SuiteId => ALL_SUITES.includes(id as SuiteId));
  return valid.length > 0 ? valid : undefined;
}

function formatTable(report: FrontierEvalReport): string {
  const lines: string[] = ['Superhuman Frontier Evals (S1-S5)'];
  for (const suite of report.suites) {
    lines.push(
      `\n[${suite.passed ? 'PASS' : 'FAIL'}] ${suite.name} (${suite.sampleCount} samples, ${suite.durationMs}ms)`
    );
    for (const m of suite.metrics) {
      const mark = m.passed ? 'PASS' : 'FAIL';
      lines.push(
        `  - ${mark} ${m.id}: ${m.value}${m.unit} (gate ${m.comparator} ${m.threshold}${m.unit})`
      );
    }
  }
  if (report.failedMetrics.length > 0) {
    lines.push(`\nFAILED (${report.failedMetrics.length} threshold regression(s)):`);
    for (const failure of report.failedMetrics) lines.push(`  - ${failure}`);
  } else {
    lines.push(`\nPASSED: all ${report.suites.length} frontier eval suites met blocking gates.`);
  }
  return `${lines.join('\n')}\n`;
}

async function main(args: readonly string[]): Promise<number> {
  const report = await runSuperhumanFrontierEvals({ suites: parseSuiteFilter(args) });
  if (args.includes('--json')) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    process.stdout.write(formatTable(report));
  }
  return report.passed ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2))
    .then((code) => process.exit(code))
    .catch((err: unknown) => {
      process.stderr.write(
        `Superhuman frontier eval runner crashed: ${err instanceof Error ? err.message : String(err)}\n`
      );
      process.exit(1);
    });
}
