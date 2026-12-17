import { mergeBaseOf, resolveGitRef, runGitMergeTree } from './git-merge-tree.ts';
import { buildManifestSnapshots, type BranchGitSnapshot } from './git-train-ops.ts';
import {
  expectedLanesOf,
  topologicalOrderPrs,
  type PrNode,
  type ReleaseTrainManifest,
  type WaveNode,
} from './release-train-schema.ts';
import {
  checkStackRetargets,
  type OpenPrState,
  type StackIssue,
  type StackRetargetReport,
} from './stack-retarget-check.ts';
import {
  buildDependencyMaps,
  buildFirestoreIndexGuards,
  collectTransitiveWaveDeps,
  type DependencyMaps,
} from './train-graph.ts';
import type {
  BlockingReason,
  DeferredConflictItem,
  EvaluateTrainOptions,
  MergeTrainReport,
  PrTrainItem,
} from './train-types.ts';

function isCrisisApprovedOnHead(
  pr: PrNode,
  snap: BranchGitSnapshot,
  prState: OpenPrState | undefined,
  explicitApproved: ReadonlySet<string>
): boolean {
  if (explicitApproved.has(pr.id)) return true;
  if (!prState?.crisisApprovedOnHead) return false;
  if (prState.headSha && snap.headSha) {
    return snap.headSha.toLowerCase().startsWith(prState.headSha.toLowerCase());
  }
  return true;
}

function selectParallelBatch(
  candidates: readonly PrTrainItem[],
  snapshots: ReadonlyMap<string, BranchGitSnapshot>,
  defaultBaseRef: string,
  cwd: string
): {
  readonly readyToMerge: readonly PrTrainItem[];
  readonly deferredConflict: readonly DeferredConflictItem[];
  readonly gitErrors: number;
} {
  const readyToMerge: PrTrainItem[] = [];
  const deferredConflict: DeferredConflictItem[] = [];
  let gitErrors = 0;
  let cumulativeTreeRef = defaultBaseRef;

  for (const candidate of candidates) {
    const candRef = snapshots.get(candidate.prId)?.resolvedRef;
    if (!candRef) continue;
    const conflicts: Array<{ prId: string; conflictingFiles: readonly string[] }> = [];

    for (const selected of readyToMerge) {
      const selRef = snapshots.get(selected.prId)?.resolvedRef;
      if (!selRef) continue;
      const merge = runGitMergeTree(selRef, candRef, cwd);
      if (merge.status === 'conflict') {
        conflicts.push({ prId: selected.prId, conflictingFiles: merge.conflictingFiles });
      } else if (merge.status === 'error') {
        gitErrors += 1;
        conflicts.push({ prId: selected.prId, conflictingFiles: ['<git-merge-tree-error>'] });
      }
    }

    if (conflicts.length === 0) {
      const candBase = mergeBaseOf(defaultBaseRef, candRef, cwd);
      if (!candBase) {
        gitErrors += 1;
        conflicts.push({ prId: 'cumulative-batch', conflictingFiles: ['<git-merge-tree-error>'] });
      } else {
        const cumMerge = runGitMergeTree(cumulativeTreeRef, candRef, cwd, candBase);
        if (cumMerge.status === 'conflict') {
          conflicts.push({ prId: 'cumulative-batch', conflictingFiles: cumMerge.conflictingFiles });
        } else if (cumMerge.status === 'error') {
          gitErrors += 1;
          conflicts.push({
            prId: 'cumulative-batch',
            conflictingFiles: ['<git-merge-tree-error>'],
          });
        } else if (cumMerge.treeOid) {
          cumulativeTreeRef = cumMerge.treeOid;
        }
      }
    }

    if (conflicts.length === 0) readyToMerge.push(candidate);
    else deferredConflict.push({ pr: candidate, conflictsWith: conflicts });
  }
  return { readyToMerge, deferredConflict, gitErrors };
}

interface BlockingContext extends DependencyMaps {
  readonly defaultBase: string;
  readonly wavesById: ReadonlyMap<string, WaveNode>;
  readonly snapshots: ReadonlyMap<string, BranchGitSnapshot>;
  readonly stackIssueByPrId: ReadonlyMap<string, StackIssue>;
  readonly firestoreIndexesDeployed: ReadonlySet<string>;
}

function collectDependencyBlockers(pr: PrNode, ctx: BlockingContext): BlockingReason[] {
  const reasons: BlockingReason[] = [];
  for (const depId of ctx.directDepsById.get(pr.id) ?? []) {
    if (!ctx.snapshots.get(depId)?.merged) {
      reasons.push({
        code: 'unmerged-pr-dep',
        blockerId: depId,
        message: `Prerequisite PR ${depId} is not merged onto ${ctx.defaultBase}`,
      });
    }
  }
  for (const depWaveId of collectTransitiveWaveDeps(pr.wave, ctx.wavesById)) {
    const remaining = ctx.unmergedByWave.get(depWaveId) ?? [];
    if (remaining.length > 0) {
      const preview = remaining.slice(0, 5).join(', ') + (remaining.length > 5 ? ', ...' : '');
      reasons.push({
        code: 'unmerged-wave-dep',
        blockerId: depWaveId,
        message: `Prerequisite wave "${depWaveId}" has ${remaining.length} unmerged PR(s): ${preview}`,
      });
    }
  }
  for (const ancId of ctx.transitiveDepsById.get(pr.id) ?? []) {
    const anc = ctx.byId.get(ancId);
    if (anc?.requiresFirestoreIndexDeployFirst && !ctx.firestoreIndexesDeployed.has(anc.id)) {
      reasons.push({
        code: 'firestore-index-deploy-required',
        blockerId: anc.id,
        message: `Firestore indexes from ${anc.id} must be deployed before ${pr.id} merges`,
      });
    }
  }
  return reasons;
}

function collectGitAndStackBlockers(
  pr: PrNode,
  snap: BranchGitSnapshot,
  ctx: BlockingContext
): { readonly reasons: readonly BlockingReason[]; readonly gitError: boolean } {
  const reasons: BlockingReason[] = [];
  let gitError = false;
  const stackIssue = ctx.stackIssueByPrId.get(pr.id);
  if (stackIssue) {
    reasons.push({
      code: stackIssue.code === 'orphan-target-base' ? 'orphan-target-base' : 'stale-stack',
      blockerId: stackIssue.observedBaseBranch,
      message: stackIssue.message,
    });
  }
  if (snap.baseMergeStatus === 'conflict') {
    reasons.push({
      code: 'base-merge-conflict',
      blockerId: ctx.defaultBase,
      message: `Conflicts with ${ctx.defaultBase}: ${snap.baseConflictFiles.join(', ')}`,
    });
  } else if (snap.baseMergeStatus === 'error') {
    gitError = true;
    reasons.push({
      code: 'git-error',
      blockerId: pr.branch,
      message: snap.error ?? `Git error inspecting ${pr.branch}`,
    });
  }
  return { reasons, gitError };
}

interface PartitionedPrs {
  readonly merged: readonly PrTrainItem[];
  readonly planned: readonly PrTrainItem[];
  readonly blocked: readonly PrTrainItem[];
  readonly crisisApprovalBatch: readonly PrTrainItem[];
  readonly readyCandidates: readonly PrTrainItem[];
  readonly gitErrors: number;
}

function partitionScopedPrs(
  scopedPrs: readonly PrNode[],
  blockCtx: BlockingContext,
  stateByBranch: ReadonlyMap<string, OpenPrState>,
  crisisApprovedPrIds: ReadonlySet<string>
): PartitionedPrs {
  const merged: PrTrainItem[] = [];
  const planned: PrTrainItem[] = [];
  const blocked: PrTrainItem[] = [];
  const crisisApprovalBatch: PrTrainItem[] = [];
  const readyCandidates: PrTrainItem[] = [];
  let gitErrors = 0;

  for (const pr of scopedPrs) {
    const snap = blockCtx.snapshots.get(pr.id);
    if (!snap) continue;
    const requiresCrisis =
      pr.crisisApprovalRequired || expectedLanesOf(pr.autonomyLane).includes('crisis');
    const crisisApproved = isCrisisApprovedOnHead(
      pr,
      snap,
      stateByBranch.get(pr.branch),
      crisisApprovedPrIds
    );
    const baseItem: PrTrainItem = {
      prId: pr.id,
      wave: pr.wave,
      waveOrder: blockCtx.wavesById.get(pr.wave)?.order ?? Number.MAX_SAFE_INTEGER,
      branch: pr.branch,
      baseBranch: pr.baseBranch,
      autonomyLane: pr.autonomyLane,
      crisisApprovalRequired: requiresCrisis,
      crisisApprovedOnHead: crisisApproved,
      requiresFirestoreIndexDeployFirst: pr.requiresFirestoreIndexDeployFirst,
      headSha: snap.headSha,
      mergedBy: snap.mergedBy,
      blockingReasons: [],
    };
    if (snap.merged) {
      merged.push(baseItem);
      continue;
    }
    if (!snap.exists) {
      planned.push(baseItem);
      continue;
    }
    const gitStack = collectGitAndStackBlockers(pr, snap, blockCtx);
    if (gitStack.gitError) gitErrors += 1;
    const reasons = [...collectDependencyBlockers(pr, blockCtx), ...gitStack.reasons];
    const item: PrTrainItem = { ...baseItem, blockingReasons: reasons };
    if (reasons.length > 0) blocked.push(item);
    else if (requiresCrisis && !crisisApproved) crisisApprovalBatch.push(item);
    else readyCandidates.push(item);
  }
  return { merged, planned, blocked, crisisApprovalBatch, readyCandidates, gitErrors };
}

function assembleReport(params: {
  readonly manifest: ReleaseTrainManifest;
  readonly waveFilter: string | null;
  readonly remote: string;
  readonly defaultBaseRef: string;
  readonly scopedCount: number;
  readonly buckets: PartitionedPrs;
  readonly parallel: ReturnType<typeof selectParallelBatch>;
  readonly orderedPrs: readonly PrNode[];
  readonly depMaps: DependencyMaps;
  readonly snapshots: ReadonlyMap<string, BranchGitSnapshot>;
  readonly stackReport: StackRetargetReport;
  readonly firestoreIndexesDeployed: ReadonlySet<string>;
}): MergeTrainReport {
  const { manifest, waveFilter, remote, defaultBaseRef, scopedCount, buckets, parallel } = params;
  const firestoreIndexGuards = buildFirestoreIndexGuards(
    params.orderedPrs,
    params.depMaps.transitiveDepsById,
    params.snapshots,
    params.firestoreIndexesDeployed
  );
  const scopedStackIssues = waveFilter
    ? params.stackReport.stackIssues.filter(
        (i) => params.depMaps.byId.get(i.prId)?.wave === waveFilter
      )
    : params.stackReport.stackIssues;
  const rolloutParityMismatches = params.stackReport.rolloutParity.filter(
    (item) => item.status !== 'match'
  ).length;

  return {
    manifestVersion: manifest.version,
    repo: manifest.repo,
    waveFilter,
    remote: remote || 'local',
    defaultBaseRef,
    generatedAt: new Date().toISOString(),
    summary: {
      totalManifestPrs: manifest.prs.length,
      scopedPrs: scopedCount,
      merged: buckets.merged.length,
      readyToMerge: parallel.readyToMerge.length,
      deferredConflict: parallel.deferredConflict.length,
      crisisApprovalBatch: buckets.crisisApprovalBatch.length,
      blocked: buckets.blocked.length,
      planned: buckets.planned.length,
      stackIssues: scopedStackIssues.length,
      activeFirestoreGuards: firestoreIndexGuards.filter((g) => g.guardStatus !== 'satisfied')
        .length,
      rolloutParityMismatches,
      gitErrors: buckets.gitErrors + parallel.gitErrors,
    },
    readyToMerge: parallel.readyToMerge,
    deferredConflict: parallel.deferredConflict,
    crisisApprovalBatch: buckets.crisisApprovalBatch,
    blocked: buckets.blocked,
    merged: buckets.merged,
    planned: buckets.planned,
    firestoreIndexGuards,
    stackIssues: scopedStackIssues,
    rolloutParity: params.stackReport.rolloutParity,
  };
}

export function evaluateMergeTrain(
  manifest: ReleaseTrainManifest,
  options: EvaluateTrainOptions = {}
): MergeTrainReport {
  const cwd = options.cwd ?? process.cwd();
  const remote = options.remote ?? 'origin';
  const waveFilter = options.wave ?? null;
  const prStates = options.prStates ?? [];
  const firestoreIndexesDeployed = options.firestoreIndexesDeployed ?? new Set<string>();
  const crisisApprovedPrIds = options.crisisApprovedPrIds ?? new Set<string>();

  const wavesById = new Map(manifest.waves.map((w) => [w.id, w]));
  if (waveFilter && !wavesById.has(waveFilter)) {
    throw new Error(`Unknown wave "${waveFilter}" in release-train manifest`);
  }
  const defaultBaseRef = resolveGitRef(manifest.defaultBase, remote, cwd);
  if (!defaultBaseRef) {
    throw new Error(
      `Default base branch "${manifest.defaultBase}" not found (remote="${remote || 'local'}")`
    );
  }

  const stateByBranch = new Map(prStates.map((s) => [s.branch, s]));
  const mergedOverride = new Set(prStates.filter((s) => s.state === 'MERGED').map((s) => s.branch));
  const snapshots = buildManifestSnapshots(manifest, remote, defaultBaseRef, mergedOverride, cwd);
  const stackReport = checkStackRetargets(manifest, snapshots, defaultBaseRef, {
    cwd,
    remote,
    prStates,
    rolloutIndexPaths: options.rolloutIndexPaths,
  });

  const orderedPrs = topologicalOrderPrs(manifest);
  const depMaps = buildDependencyMaps(manifest, orderedPrs, snapshots);
  const blockCtx: BlockingContext = {
    defaultBase: manifest.defaultBase,
    ...depMaps,
    wavesById,
    snapshots,
    stackIssueByPrId: new Map(stackReport.stackIssues.map((i) => [i.prId, i])),
    firestoreIndexesDeployed,
  };
  const scopedPrs = waveFilter ? orderedPrs.filter((pr) => pr.wave === waveFilter) : orderedPrs;
  const buckets = partitionScopedPrs(scopedPrs, blockCtx, stateByBranch, crisisApprovedPrIds);
  const parallel = selectParallelBatch(buckets.readyCandidates, snapshots, defaultBaseRef, cwd);

  return assembleReport({
    manifest,
    waveFilter,
    remote,
    defaultBaseRef,
    scopedCount: scopedPrs.length,
    buckets,
    parallel,
    orderedPrs,
    depMaps,
    snapshots,
    stackReport,
    firestoreIndexesDeployed,
  });
}
