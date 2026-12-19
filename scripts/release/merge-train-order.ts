#!/usr/bin/env npx tsx
/**
 * Dependency-ordered merge-train status, next-batch planner, and out-of-order
 * merge refusal gate (`pnpm release:train-status`, `pnpm release:next-batch`).
 *
 * Strictly read-only: inspects git ancestry, squash-merges, pairwise mergeability,
 * stacked PR bases, Firestore index deploy guards, and crisis-lane approval gating.
 */
import { pathToFileURL } from 'node:url';

import { evaluateMergeGate, type MergeGateResult } from './merge-gate.ts';
import { DEFAULT_MANIFEST_PATH, loadReleaseTrainManifest } from './release-train-schema.ts';
import { loadOpenPrStates } from './stack-retarget-check.ts';
import { evaluateMergeTrain } from './train-evaluator.ts';
import type { MergeTrainReport } from './train-types.ts';

export interface TrainCliOptions {
  readonly nextBatch: boolean;
  readonly wave?: string;
  readonly json: boolean;
  readonly remote: string;
  readonly manifestPath: string;
  readonly prStatePath?: string;
  readonly firestoreDeployed: readonly string[];
  readonly crisisApproved: readonly string[];
  readonly rolloutIndexPaths: readonly string[];
  readonly checkStacks: boolean;
  readonly checkMergeTargets: readonly string[];
  readonly cwd?: string;
}

export interface TrainCliResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

function splitCsv(raw: string): string[] {
  return raw
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

interface MutableCliState {
  nextBatch: boolean;
  wave?: string;
  json: boolean;
  remote: string;
  manifestPath: string;
  prStatePath?: string;
  firestoreDeployed: string[];
  crisisApproved: string[];
  rolloutIndexPaths: string[];
  checkStacks: boolean;
  checkMergeTargets: string[];
}

function consumeValueFlag(flag: string, value: string, state: MutableCliState): boolean {
  if (flag === '--wave') state.wave = value;
  else if (flag === '--remote') state.remote = value;
  else if (flag === '--manifest') state.manifestPath = value;
  else if (flag === '--pr-state') state.prStatePath = value;
  else if (flag === '--firestore-deployed') state.firestoreDeployed.push(...splitCsv(value));
  else if (flag === '--crisis-approved') state.crisisApproved.push(...splitCsv(value));
  else if (flag === '--rollout-index') state.rolloutIndexPaths.push(value);
  else if (flag === '--check-merge') state.checkMergeTargets.push(...splitCsv(value));
  else return false;
  return true;
}

const VALUE_FLAGS = new Set([
  '--wave',
  '--remote',
  '--manifest',
  '--pr-state',
  '--firestore-deployed',
  '--crisis-approved',
  '--rollout-index',
  '--check-merge',
]);

export function parseTrainCliArgs(argv: readonly string[]): TrainCliOptions {
  const state: MutableCliState = {
    nextBatch: false,
    json: false,
    remote: 'origin',
    manifestPath: DEFAULT_MANIFEST_PATH,
    firestoreDeployed: [],
    crisisApproved: [],
    rolloutIndexPaths: [],
    checkStacks: false,
    checkMergeTargets: [],
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--') continue;
    else if (arg === '--next-batch') state.nextBatch = true;
    else if (arg === '--json') state.json = true;
    else if (arg === '--check-stacks') state.checkStacks = true;
    else if (arg.includes('=')) {
      const eq = arg.indexOf('=');
      if (!consumeValueFlag(arg.slice(0, eq), arg.slice(eq + 1), state)) {
        throw new Error(`Unknown argument: "${arg}"`);
      }
    } else if (VALUE_FLAGS.has(arg) && argv[i + 1] !== undefined) {
      consumeValueFlag(arg, argv[++i], state);
    } else {
      throw new Error(`Unknown or incomplete argument: "${arg}"`);
    }
  }
  return state;
}

function appendReadyAndConflictSections(report: MergeTrainReport, lines: string[]): void {
  lines.push('', `Ready-to-Merge Now (${report.readyToMerge.length}, parallel non-conflicting):`);
  if (report.readyToMerge.length === 0) {
    lines.push('  (none)');
  } else {
    for (const pr of report.readyToMerge) {
      const idxNote = pr.requiresFirestoreIndexDeployFirst
        ? ' [DEPLOY FIRESTORE INDEXES FIRST]'
        : '';
      lines.push(
        `  - ${pr.prId} (${pr.wave}, lane=${pr.autonomyLane}) ${pr.branch} @ ${pr.headSha?.slice(0, 12) ?? '?'}${idxNote}`
      );
    }
  }

  if (report.deferredConflict.length > 0) {
    lines.push('', `Deferred Due to Pairwise Conflict (${report.deferredConflict.length}):`);
    for (const d of report.deferredConflict) {
      const peers = d.conflictsWith
        .map((c) => `${c.prId} (${c.conflictingFiles.join(', ')})`)
        .join('; ');
      lines.push(`  - ${d.pr.prId} (${d.pr.branch}) conflicts with: ${peers}`);
    }
  }
}

function appendGovernanceSections(
  report: MergeTrainReport,
  nextBatchOnly: boolean,
  lines: string[]
): void {
  lines.push(
    '',
    `Crisis-Lane Approval Batch (${report.crisisApprovalBatch.length}, single-pass sethdford review):`
  );
  if (report.crisisApprovalBatch.length === 0) {
    lines.push('  (none)');
  } else {
    for (const pr of report.crisisApprovalBatch) {
      lines.push(
        `  - ${pr.prId} (${pr.wave}, lane=${pr.autonomyLane}) ${pr.branch} @ ${pr.headSha?.slice(0, 12) ?? '?'}`
      );
    }
  }

  const activeGuards = report.firestoreIndexGuards.filter((g) => g.guardStatus !== 'satisfied');
  if (activeGuards.length > 0) {
    lines.push('', `Firestore Index Ordering Guards (${activeGuards.length} active):`);
    for (const guard of activeGuards) {
      lines.push(
        `  - ${guard.indexPrId} [${guard.guardStatus}] -> blocks: ${guard.dependentPrIds.join(', ') || '(none)'}`
      );
    }
  }

  if (report.stackIssues.length > 0) {
    lines.push('', `Stale-Stack / Orphan-Base Issues (${report.stackIssues.length}):`);
    for (const issue of report.stackIssues) {
      lines.push(
        `  - [${issue.code}] ${issue.prId}: ${issue.message} -> ${issue.recommendedAction}`
      );
    }
  }

  if (!nextBatchOnly && report.blocked.length > 0) {
    lines.push('', `Blocked on Prerequisites (${report.blocked.length}, showing up to 25):`);
    for (const pr of report.blocked.slice(0, 25)) {
      const detail = pr.blockingReasons.map((r) => `${r.code}:${r.blockerId}`).join(', ');
      lines.push(`  - ${pr.prId} (${pr.wave}): ${detail}`);
    }
  }
}

export function formatTrainStatusReport(report: MergeTrainReport, nextBatchOnly: boolean): string {
  const { summary } = report;
  const heading = nextBatchOnly ? 'Release-Train Next Batch' : 'Release-Train Status';
  const lines: string[] = [
    `${heading} (${report.repo}, base=${report.defaultBaseRef}, wave=${report.waveFilter ?? 'ALL'})`,
    `PRs scoped: ${summary.scopedPrs}/${summary.totalManifestPrs} | merged: ${summary.merged} | ready now: ${summary.readyToMerge} | deferred conflict: ${summary.deferredConflict}`,
    `Crisis approval batch: ${summary.crisisApprovalBatch} | blocked: ${summary.blocked} | planned/missing: ${summary.planned}`,
    `Stack issues: ${summary.stackIssues} | active Firestore guards: ${summary.activeFirestoreGuards} | rollout parity mismatches: ${summary.rolloutParityMismatches} | git errors: ${summary.gitErrors}`,
  ];
  appendReadyAndConflictSections(report, lines);
  appendGovernanceSections(report, nextBatchOnly, lines);
  return `${lines.join('\n')}\n`;
}

export function formatMergeGateResult(gate: MergeGateResult): string {
  const lines: string[] = [`Merge-Order Gate: ${gate.ok ? 'PASS' : 'REFUSED'}`];
  for (const d of gate.decisions) {
    const label = d.prId ? `${d.prId} (${d.branch})` : d.target;
    lines.push(`  - [${d.status.toUpperCase()}] ${label}`);
    for (const reason of d.reasons) {
      lines.push(`      ${reason}`);
    }
  }
  for (const err of gate.batchErrors) {
    lines.push(`  - [BATCH-REFUSED] ${err}`);
  }
  return `${lines.join('\n')}\n`;
}

function buildStatusCliResult(report: MergeTrainReport, options: TrainCliOptions): TrainCliResult {
  const stdout = options.json
    ? `${JSON.stringify(report, null, 2)}\n`
    : formatTrainStatusReport(report, options.nextBatch);
  const hasStackFailure =
    options.checkStacks &&
    (report.summary.stackIssues > 0 || report.summary.rolloutParityMismatches > 0);
  return {
    exitCode: report.summary.gitErrors > 0 || hasStackFailure ? 1 : 0,
    stdout,
    stderr: '',
  };
}

export function runMergeTrainCli(
  argv: readonly string[],
  overrides: Partial<Pick<TrainCliOptions, 'cwd'>> = {}
): TrainCliResult {
  let options: TrainCliOptions;
  try {
    options = { ...parseTrainCliArgs(argv), ...overrides };
  } catch (err) {
    return {
      exitCode: 2,
      stdout: '',
      stderr: `${err instanceof Error ? err.message : String(err)}\n`,
    };
  }

  try {
    const manifest = loadReleaseTrainManifest(options.manifestPath);
    if (options.wave && !manifest.waves.some((w) => w.id === options.wave)) {
      return {
        exitCode: 2,
        stdout: '',
        stderr: `Unknown wave "${options.wave}". Available: ${manifest.waves.map((w) => w.id).join(', ')}\n`,
      };
    }

    const prStates = options.prStatePath ? loadOpenPrStates(options.prStatePath) : [];
    const report = evaluateMergeTrain(manifest, {
      cwd: options.cwd,
      remote: options.remote,
      wave: options.wave,
      prStates,
      firestoreIndexesDeployed: new Set(options.firestoreDeployed),
      crisisApprovedPrIds: new Set(options.crisisApproved),
      rolloutIndexPaths: options.rolloutIndexPaths,
    });

    if (options.checkMergeTargets.length === 0) {
      return buildStatusCliResult(report, options);
    }

    const gate = evaluateMergeGate(manifest, report, options.checkMergeTargets, {
      cwd: options.cwd,
      remote: options.remote,
    });
    const stdout = options.json
      ? `${JSON.stringify({ gate, summary: report.summary }, null, 2)}\n`
      : formatMergeGateResult(gate);
    return { exitCode: gate.ok && report.summary.gitErrors === 0 ? 0 : 1, stdout, stderr: '' };
  } catch (err) {
    return {
      exitCode: 1,
      stdout: '',
      stderr: `${err instanceof Error ? err.message : String(err)}\n`,
    };
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = runMergeTrainCli(process.argv.slice(2));
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  process.exit(result.exitCode);
}
