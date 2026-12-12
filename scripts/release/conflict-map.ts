#!/usr/bin/env npx tsx
/**
 * Release-train cross-branch conflict-map & autonomy-lane validator.
 *
 * Strictly read-only: uses `git merge-tree --write-tree` and `git diff` without
 * modifying the index, working tree, or any git refs.
 *
 * Usage:
 *   pnpm release:conflict-map [--wave <id>] [--json] [--remote <name>]
 *                             [--manifest <path>] [--fail-on-conflict] [--all-pairs]
 */
import { pathToFileURL } from 'node:url';

import { analyzeConflictMap, type ConflictMapReport } from './conflict-analyzer.ts';
import { DEFAULT_MANIFEST_PATH, loadReleaseTrainManifest } from './release-train-schema.ts';

export interface CliOptions {
  readonly wave?: string;
  readonly json: boolean;
  readonly remote: string;
  readonly manifestPath: string;
  readonly failOnConflict: boolean;
  readonly allPairs: boolean;
  readonly cwd?: string;
  readonly policyPath?: string;
}

export interface CliResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

export function parseCliArgs(argv: readonly string[]): CliOptions {
  let wave: string | undefined;
  let json = false;
  let remote = 'origin';
  let manifestPath = DEFAULT_MANIFEST_PATH;
  let failOnConflict = false;
  let allPairs = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--json') {
      json = true;
    } else if (arg === '--fail-on-conflict') {
      failOnConflict = true;
    } else if (arg === '--all-pairs') {
      allPairs = true;
    } else if (arg === '--wave' && argv[i + 1]) {
      wave = argv[++i];
    } else if (arg.startsWith('--wave=')) {
      wave = arg.slice('--wave='.length);
    } else if (arg === '--remote' && argv[i + 1] !== undefined) {
      remote = argv[++i];
    } else if (arg.startsWith('--remote=')) {
      remote = arg.slice('--remote='.length);
    } else if (arg === '--manifest' && argv[i + 1]) {
      manifestPath = argv[++i];
    } else if (arg.startsWith('--manifest=')) {
      manifestPath = arg.slice('--manifest='.length);
    } else {
      throw new Error(`Unknown or incomplete argument: "${arg}"`);
    }
  }

  return { wave, json, remote, manifestPath, failOnConflict, allPairs };
}

export function formatHumanReport(report: ConflictMapReport): string {
  const { summary } = report;
  const lines: string[] = [
    `Release-Train Conflict Map (${report.repo}, base=${report.defaultBaseRef}, wave=${report.waveFilter ?? 'ALL'})`,
    `PRs scoped: ${summary.scopedPrs}/${summary.totalManifestPrs} | present: ${summary.presentBranches} | planned/missing: ${summary.missingBranches}`,
    `Pairwise checked: ${summary.pairwiseChecked} | conflicts: ${summary.pairwiseConflicts} | file overlaps: ${summary.pairwiseOverlaps} | base conflicts: ${summary.baseConflicts}`,
    `Hot-file collisions: ${summary.hotFileCollisions} | autonomy mismatches: ${summary.autonomyMismatches} | git errors: ${summary.gitErrors}`,
  ];

  const conflicts = report.overlaps.filter((o) => !o.isStacked && o.mergeStatus === 'conflict');
  if (conflicts.length > 0) {
    lines.push('', 'Merge Conflicts:');
    for (const c of conflicts) {
      lines.push(
        `  - ${c.prA} (${c.waveA}) x ${c.prB} (${c.waveB}): ${c.conflictingFiles.join(', ')}`
      );
    }
  }

  if (report.hotFileContention.length > 0) {
    lines.push('', 'Hot-File Contention (top 15):');
    for (const h of report.hotFileContention.slice(0, 15)) {
      lines.push(`  - ${h.file} [${h.prIds.length} PRs]: ${h.prIds.join(', ')}`);
    }
  }

  if (report.autonomyMismatches.length > 0) {
    lines.push('', 'Autonomy-Policy Mismatches (BLOCKING):');
    for (const m of report.autonomyMismatches) {
      lines.push(
        `  - ${m.prId} (${m.branch}): declared=${m.declaredLane}, actual=[${m.actualLanes.join(',')}] (${m.mismatchReasons.join('; ')})`
      );
    }
  }

  return `${lines.join('\n')}\n`;
}

export function runConflictMapCli(
  argv: readonly string[],
  overrides: Partial<Pick<CliOptions, 'cwd' | 'policyPath'>> = {}
): CliResult {
  let options: CliOptions;
  try {
    options = { ...parseCliArgs(argv), ...overrides };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { exitCode: 2, stdout: '', stderr: `${msg}\n` };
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

    const report = analyzeConflictMap(manifest, {
      cwd: options.cwd,
      remote: options.remote,
      wave: options.wave,
      policyPath: options.policyPath,
      checkAllPairs: options.allPairs,
    });

    const stdout = options.json
      ? `${JSON.stringify(report, null, 2)}\n`
      : formatHumanReport(report);
    const hasAutonomyFailure = report.summary.autonomyMismatches > 0;
    const hasGitError = report.summary.gitErrors > 0;
    const hasConflictFailure =
      options.failOnConflict &&
      (report.summary.pairwiseConflicts > 0 || report.summary.baseConflicts > 0);

    return {
      exitCode: hasAutonomyFailure || hasGitError || hasConflictFailure ? 1 : 0,
      stdout,
      stderr: '',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { exitCode: 1, stdout: '', stderr: `${msg}\n` };
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = runConflictMapCli(process.argv.slice(2));
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  process.exit(result.exitCode);
}
