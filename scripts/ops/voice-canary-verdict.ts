#!/usr/bin/env tsx
/**
 * Full-Duplex Voice Canary Verdict CLI.
 * Exits: 0 = promote, 2 = hold, 1 = rollback or input error.
 */

import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import type {
  CanaryDecision,
  VoiceCanaryEvaluation,
  VoiceEvalScorePayload,
} from '../../src/services/voice-eval/canary-gate-types.js';
import { evaluateVoiceCanary } from '../../src/services/voice-eval/full-duplex-canary-gate.js';

const USAGE =
  'Usage: voice-canary-verdict.ts --baseline <path...> --candidate <path...> [--min-runs N] [--json|--markdown] [--out FILE]\nExit codes: 0 = promote, 2 = hold, 1 = rollback or input error.';

const splitPaths = (xs: string[] | undefined): string[] =>
  (xs ?? [])
    .flatMap((v) => v.split(','))
    .map((v) => v.trim())
    .filter(Boolean);

export function parseCanaryVerdictArgs(argv: string[]) {
  const { values } = parseArgs({
    args: argv,
    options: {
      baseline: { type: 'string', multiple: true },
      candidate: { type: 'string', multiple: true },
      'min-runs': { type: 'string' },
      'baseline-label': { type: 'string' },
      'candidate-label': { type: 'string' },
      json: { type: 'boolean', default: false },
      markdown: { type: 'boolean', default: false },
      out: { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false },
    },
    strict: true,
    allowPositionals: false,
  });
  const minRuns = values['min-runs'] === undefined ? 1 : Number(values['min-runs']);
  if (!Number.isInteger(minRuns) || minRuns < 1) {
    throw new Error(`--min-runs must be a positive integer, got: ${values['min-runs']}`);
  }
  return {
    baselinePaths: splitPaths(values.baseline),
    candidatePaths: splitPaths(values.candidate),
    minRuns,
    baselineLabel: values['baseline-label'] ?? 'baseline',
    candidateLabel: values['candidate-label'] ?? 'candidate',
    jsonOnly: Boolean(values.json),
    markdownOnly: Boolean(values.markdown),
    outFile: values.out,
    help: Boolean(values.help),
  };
}

export function loadScorePayloads(paths: readonly string[]): VoiceEvalScorePayload[] {
  const files = paths.flatMap((raw) => {
    const abs = resolve(raw);
    if (!statSync(abs).isDirectory()) return [abs];
    return readdirSync(abs)
      .filter((n) => n.endsWith('.score.json'))
      .sort()
      .map((n) => join(abs, n));
  });
  return files.map((file) => {
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error(`Expected JSON object in ${file}`);
    }
    const payload = parsed as VoiceEvalScorePayload;
    return payload.scenario ? payload : { ...payload, scenario: basename(file, '.score.json') };
  });
}

export const exitCodeForDecision = (d: CanaryDecision): number =>
  d === 'promote' ? 0 : d === 'hold' ? 2 : 1;

export function runCanaryVerdictCli(
  argv: string[],
  io: { stdout: (s: string) => void; stderr: (s: string) => void } = {
    stdout: (s) => void process.stdout.write(s),
    stderr: (s) => void process.stderr.write(s),
  }
): { exitCode: number; evaluation?: VoiceCanaryEvaluation } {
  try {
    const args = parseCanaryVerdictArgs(argv);
    if (args.help) {
      io.stdout(`${USAGE}\n`);
      return { exitCode: 0 };
    }
    if (args.candidatePaths.length === 0 && args.baselinePaths.length === 0) {
      io.stderr(`At least --candidate must be provided.\n${USAGE}\n`);
      return { exitCode: 1 };
    }
    const evaluation = evaluateVoiceCanary(
      loadScorePayloads(args.baselinePaths),
      loadScorePayloads(args.candidatePaths),
      {
        minRuns: args.minRuns,
        baselineLabel: args.baselineLabel,
        candidateLabel: args.candidateLabel,
      }
    );
    const json = `${JSON.stringify(evaluation, null, 2)}\n`;
    if (args.outFile) writeFileSync(resolve(args.outFile), json, 'utf8');
    io.stdout(
      args.jsonOnly
        ? json
        : args.markdownOnly
          ? `${evaluation.summaryMarkdown}\n`
          : `${evaluation.summaryMarkdown}\n\n${json}`
    );
    return { exitCode: exitCodeForDecision(evaluation.decision), evaluation };
  } catch (error) {
    io.stderr(`${error instanceof Error ? error.message : String(error)}\n${USAGE}\n`);
    return { exitCode: 1 };
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(runCanaryVerdictCli(process.argv.slice(2)).exitCode);
}
