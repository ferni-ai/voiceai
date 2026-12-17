#!/usr/bin/env npx tsx
/**
 * Combined-wave ephemeral pre-merge integration synthesizer (`pnpm release:wave-check`).
 *
 * Creates an isolated temporary worktree from the base ref, sequentially merges target
 * branches (from `--branches` or `--wave` ready batch via `merge-train-order`), runs
 * combined semantic verification gates, bisects offending branch pairs on failure, and
 * always cleans up the ephemeral worktree in `finally`.
 */
import { pathToFileURL } from 'node:url';

import type { Lane } from '../ci/autonomy-lanes.ts';

import { commitShaOf, resolveGitRef } from './git-merge-tree.ts';
import {
  DEFAULT_MANIFEST_PATH,
  expectedLanesOf,
  loadReleaseTrainManifest,
} from './release-train-schema.ts';
import { loadOpenPrStates } from './stack-retarget-check.ts';
import { evaluateMergeTrain } from './train-evaluator.ts';
import {
  linkHostNodeModules,
  mergeBranchesSequentially,
  syncGeneratedListsInWorktree,
  withEphemeralWorktree,
} from './wave-ephemeral-worktree.ts';
import { bisectFailingGate } from './wave-integration-bisect.ts';
import {
  formatWaveIntegrationReport,
  parseWaveCheckArgs,
  type WaveCheckCliOptions,
  type WaveCheckCliResult,
} from './wave-integration-cli.ts';
import { runDefaultGate } from './wave-integration-gates.ts';
import {
  DEFAULT_GATE_NAMES,
  type AutonomyRollup,
  type BisectionFinding,
  type GateName,
  type GateResult,
  type MergePhaseResult,
  type TargetBranch,
  type WaveIntegrationOptions,
  type WaveIntegrationReport,
} from './wave-integration-types.ts';

export {
  formatWaveIntegrationReport,
  parseWaveCheckArgs,
  type AutonomyRollup,
  type BisectionFinding,
  type GateName,
  type GateResult,
  type MergePhaseResult,
  type TargetBranch,
  type WaveCheckCliOptions,
  type WaveCheckCliResult,
  type WaveIntegrationOptions,
  type WaveIntegrationReport,
};

interface ResolvedTargetSelection {
  readonly repo: string;
  readonly baseRef: string;
  readonly baseSha: string;
  readonly waveId: string | null;
  readonly targetBranches: readonly TargetBranch[];
  readonly expectedLanes?: readonly Lane[];
}

function resolveRefOrSha(ref: string, remote: string, cwd: string): string | null {
  const fromRef = resolveGitRef(ref, remote, cwd);
  if (fromRef) return fromRef;
  return commitShaOf(ref, cwd) ? ref : null;
}

function resolveExplicitBranches(
  branches: readonly string[],
  options: WaveIntegrationOptions,
  cwd: string,
  remote: string
): ResolvedTargetSelection {
  const rawBase = options.baseRef ?? 'main';
  const baseRef = resolveRefOrSha(rawBase, remote, cwd);
  const baseSha = baseRef ? commitShaOf(baseRef, cwd) : null;
  if (!baseRef || !baseSha) {
    throw new Error(`Unable to resolve base ref "${rawBase}" (remote="${remote || 'local'}")`);
  }

  const targetBranches: TargetBranch[] = branches.map((branch) => {
    const resolvedRef = resolveRefOrSha(branch, remote, cwd);
    const headSha = resolvedRef ? commitShaOf(resolvedRef, cwd) : null;
    if (!resolvedRef || !headSha) {
      throw new Error(
        `Unable to resolve target branch "${branch}" (remote="${remote || 'local'}")`
      );
    }
    return { branch, resolvedRef, headSha };
  });

  return {
    repo: 'ferni-ai/voiceai',
    baseRef,
    baseSha,
    waveId: options.wave ?? null,
    targetBranches,
  };
}

function resolveWaveReadyBranches(
  wave: string,
  options: WaveIntegrationOptions,
  cwd: string,
  remote: string
): ResolvedTargetSelection {
  const manifest = loadReleaseTrainManifest(options.manifestPath ?? DEFAULT_MANIFEST_PATH);
  const prStates = options.prStatePath ? loadOpenPrStates(options.prStatePath) : [];
  const trainReport = evaluateMergeTrain(manifest, {
    cwd,
    remote,
    wave,
    prStates,
    firestoreIndexesDeployed: new Set(options.firestoreDeployed ?? []),
    crisisApprovedPrIds: new Set(options.crisisApproved ?? []),
  });

  const rawBase = options.baseRef ?? manifest.defaultBase;
  const baseRef = resolveRefOrSha(rawBase, remote, cwd) ?? trainReport.defaultBaseRef;
  const baseSha = commitShaOf(baseRef, cwd);
  if (!baseSha) {
    throw new Error(`Unable to resolve base ref "${baseRef}"`);
  }

  const expectedLaneSet = new Set<Lane>();
  const targetBranches: TargetBranch[] = trainReport.readyToMerge.map((item) => {
    const resolvedRef = resolveRefOrSha(item.branch, remote, cwd);
    if (!resolvedRef) {
      throw new Error(`Ready PR ${item.prId} branch "${item.branch}" could not be resolved`);
    }
    for (const lane of expectedLanesOf(item.autonomyLane)) expectedLaneSet.add(lane);
    return {
      branch: item.branch,
      resolvedRef,
      prId: item.prId,
      ...(item.headSha ? { headSha: item.headSha } : {}),
    };
  });

  return {
    repo: manifest.repo,
    baseRef,
    baseSha,
    waveId: wave,
    targetBranches,
    expectedLanes: [...expectedLaneSet],
  };
}

function resolveTargets(options: WaveIntegrationOptions): ResolvedTargetSelection {
  const cwd = options.cwd ?? process.cwd();
  const remote = options.remote ?? 'origin';

  if (options.branches && options.branches.length > 0) {
    return resolveExplicitBranches(options.branches, options, cwd, remote);
  }
  if (!options.wave) {
    throw new Error('Specify either --branches <csv> or --wave <id>');
  }
  return resolveWaveReadyBranches(options.wave, options, cwd, remote);
}

function selectActiveGates(options: WaveIntegrationOptions): GateName[] {
  const skipped = new Set<GateName>(options.skipGates ?? []);
  const requested: GateName[] = [...DEFAULT_GATE_NAMES];
  if (options.runUnitTests) requested.push('unit-tests');
  return requested.filter((gate) => !skipped.has(gate));
}

function executeGatesInWorktree(params: {
  readonly worktreeDir: string;
  readonly cwd: string;
  readonly selection: ResolvedTargetSelection;
  readonly activeGates: readonly GateName[];
  readonly gateRunner: (ctx: Parameters<typeof runDefaultGate>[0]) => GateResult;
  readonly policyPath?: string;
}): { readonly gates: readonly GateResult[]; readonly autonomyRollup: AutonomyRollup | null } {
  const gates: GateResult[] = [];
  let autonomyRollup: AutonomyRollup | null = null;
  for (const gate of params.activeGates) {
    const res = params.gateRunner({
      gate,
      worktreeDir: params.worktreeDir,
      sourceRepoDir: params.cwd,
      baseRef: params.selection.baseRef,
      baseSha: params.selection.baseSha,
      mergedBranches: params.selection.targetBranches,
      policyPath: params.policyPath,
      expectedLanes: params.selection.expectedLanes,
    });
    gates.push(res);
    const { autonomyRollup: rollup } = res;
    if (rollup) autonomyRollup = rollup;
  }
  return { gates, autonomyRollup };
}

export function runWaveIntegrationCheck(options: WaveIntegrationOptions): WaveIntegrationReport {
  const cwd = options.cwd ?? process.cwd();
  const selection = resolveTargets(options);
  const gateRunner = options.gateRunner ?? runDefaultGate;
  const activeGates = selectActiveGates(options);
  const bisectEnabled = options.bisectOnFailure !== false;

  const run = withEphemeralWorktree(
    cwd,
    selection.baseSha,
    (handle) => {
      const mergeResult = mergeBranchesSequentially(handle.worktreeDir, selection.targetBranches);
      if (!mergeResult.ok) {
        return {
          mergeResult,
          gates: [] as readonly GateResult[],
          autonomyRollup: null as AutonomyRollup | null,
        };
      }
      linkHostNodeModules(cwd, handle);
      syncGeneratedListsInWorktree(cwd, handle.worktreeDir);
      const { gates, autonomyRollup } = executeGatesInWorktree({
        worktreeDir: handle.worktreeDir,
        cwd,
        selection,
        activeGates,
        gateRunner,
        policyPath: options.policyPath,
      });
      return { mergeResult, gates, autonomyRollup };
    },
    { tmpRoot: options.tmpRoot, onWorktreeCreated: options.onWorktreeCreated }
  );

  const { mergeResult, gates, autonomyRollup } = run.value;
  const failedGates = gates.filter((g) => g.status === 'failed');
  const bisection: BisectionFinding[] = [];

  if (
    mergeResult.ok &&
    bisectEnabled &&
    failedGates.length > 0 &&
    selection.targetBranches.length > 0
  ) {
    for (const failed of failedGates) {
      bisection.push(
        bisectFailingGate({
          gate: failed.gate,
          branches: selection.targetBranches,
          baseRef: selection.baseRef,
          baseSha: selection.baseSha,
          repoDir: cwd,
          gateRunner,
          policyPath: options.policyPath,
          expectedLanes: selection.expectedLanes,
          tmpRoot: options.tmpRoot,
        })
      );
    }
  }

  return {
    ok: mergeResult.ok && failedGates.length === 0 && run.cleanedUp,
    repo: selection.repo,
    baseRef: selection.baseRef,
    baseSha: selection.baseSha,
    waveId: selection.waveId,
    targetBranches: selection.targetBranches,
    mergeResult,
    gates,
    autonomyRollup,
    bisection,
    ephemeralWorktreePath: run.worktreeDir,
    cleanedUp: run.cleanedUp,
    generatedAt: new Date().toISOString(),
  };
}

export function runWaveIntegrationCli(
  argv: readonly string[],
  overrides: Partial<
    Pick<WaveIntegrationOptions, 'cwd' | 'policyPath' | 'tmpRoot' | 'gateRunner'>
  > = {}
): WaveCheckCliResult {
  let cliOpts: WaveCheckCliOptions;
  try {
    cliOpts = parseWaveCheckArgs(argv);
  } catch (err) {
    return {
      exitCode: 2,
      stdout: '',
      stderr: `${err instanceof Error ? err.message : String(err)}\n`,
    };
  }

  if (!cliOpts.wave && cliOpts.branches.length === 0) {
    return {
      exitCode: 2,
      stdout: '',
      stderr: 'Usage error: provide --wave <id> or --branches <csv>\n',
    };
  }

  try {
    const report = runWaveIntegrationCheck({
      wave: cliOpts.wave,
      branches: cliOpts.branches.length > 0 ? cliOpts.branches : undefined,
      baseRef: cliOpts.baseRef,
      remote: cliOpts.remote,
      manifestPath: cliOpts.manifestPath,
      prStatePath: cliOpts.prStatePath,
      firestoreDeployed: cliOpts.firestoreDeployed,
      crisisApproved: cliOpts.crisisApproved,
      runUnitTests: cliOpts.runUnitTests,
      skipGates: cliOpts.skipGates,
      bisectOnFailure: cliOpts.bisectOnFailure,
      ...overrides,
    });

    const stdout = cliOpts.json
      ? `${JSON.stringify(report, null, 2)}\n`
      : formatWaveIntegrationReport(report);
    return { exitCode: report.ok ? 0 : 1, stdout, stderr: '' };
  } catch (err) {
    return {
      exitCode: 1,
      stdout: '',
      stderr: `${err instanceof Error ? err.message : String(err)}\n`,
    };
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = runWaveIntegrationCli(process.argv.slice(2));
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  process.exit(result.exitCode);
}
