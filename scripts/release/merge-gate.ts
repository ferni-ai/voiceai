import { resolveGitRef, runGitMergeTree } from './git-merge-tree.ts';
import type { PrNode, ReleaseTrainManifest } from './release-train-schema.ts';
import type { MergeTrainReport, PrTrainItem } from './train-types.ts';

export interface MergeGateDecision {
  readonly target: string;
  readonly prId: string | null;
  readonly branch: string | null;
  readonly allowed: boolean;
  readonly status: 'allowed' | 'already-merged' | 'refused';
  readonly reasons: readonly string[];
}

export interface MergeGateResult {
  readonly ok: boolean;
  readonly decisions: readonly MergeGateDecision[];
  readonly batchErrors: readonly string[];
}

interface IndexedTrainItem {
  readonly item: PrTrainItem;
  readonly bucket: 'ready' | 'deferred' | 'crisis' | 'blocked' | 'merged' | 'planned';
}

function indexReportItems(report: MergeTrainReport): ReadonlyMap<string, IndexedTrainItem> {
  const all = new Map<string, IndexedTrainItem>();
  for (const item of report.readyToMerge) all.set(item.prId, { item, bucket: 'ready' });
  for (const d of report.deferredConflict) all.set(d.pr.prId, { item: d.pr, bucket: 'deferred' });
  for (const item of report.crisisApprovalBatch) all.set(item.prId, { item, bucket: 'crisis' });
  for (const item of report.blocked) all.set(item.prId, { item, bucket: 'blocked' });
  for (const item of report.merged) all.set(item.prId, { item, bucket: 'merged' });
  for (const item of report.planned) all.set(item.prId, { item, bucket: 'planned' });
  return all;
}

function makeDecision(
  target: string,
  pr: PrNode | undefined,
  status: MergeGateDecision['status'],
  reasons: readonly string[]
): MergeGateDecision {
  return {
    target,
    prId: pr?.id ?? null,
    branch: pr?.branch ?? null,
    allowed: status !== 'refused',
    status,
    reasons,
  };
}

function evaluateSingleTarget(
  target: string,
  pr: PrNode | undefined,
  entry: IndexedTrainItem | undefined,
  manifest: ReleaseTrainManifest,
  report: MergeTrainReport
): { readonly decision: MergeGateDecision; readonly allowedPr: PrNode | null } {
  if (!pr) {
    return {
      decision: makeDecision(target, undefined, 'refused', [
        `Unknown PR id or branch "${target}" in release-train manifest`,
      ]),
      allowedPr: null,
    };
  }
  if (!entry) {
    return {
      decision: makeDecision(target, pr, 'refused', [
        `PR ${pr.id} is outside current wave filter "${report.waveFilter ?? ''}"`,
      ]),
      allowedPr: null,
    };
  }
  if (entry.bucket === 'merged') {
    return {
      decision: makeDecision(target, pr, 'already-merged', [
        `Already merged onto ${manifest.defaultBase} (${entry.item.mergedBy ?? 'git'})`,
      ]),
      allowedPr: null,
    };
  }
  if (entry.bucket === 'planned') {
    return {
      decision: makeDecision(target, pr, 'refused', [
        `Branch "${pr.branch}" does not exist on remote "${report.remote}"`,
      ]),
      allowedPr: null,
    };
  }

  const reasons = entry.item.blockingReasons.map((r) => `[${r.code}] ${r.message}`);
  if (entry.item.crisisApprovalRequired && !entry.item.crisisApprovedOnHead) {
    const sha = entry.item.headSha?.slice(0, 12) ?? '<unknown>';
    reasons.push(
      `[crisis-approval-required] PR ${pr.id} touches crisis lane and requires sethdford approval on HEAD ${sha}`
    );
  }
  if (reasons.length > 0) {
    return { decision: makeDecision(target, pr, 'refused', reasons), allowedPr: null };
  }
  return { decision: makeDecision(target, pr, 'allowed', []), allowedPr: pr };
}

function checkBatchInteractions(
  resolvedPrs: readonly PrNode[],
  remote: string,
  cwd: string
): readonly string[] {
  const errors: string[] = [];
  const requestedSet = new Set(resolvedPrs.map((pr) => pr.id));
  for (const pr of resolvedPrs) {
    for (const dep of pr.dependsOn) {
      if (requestedSet.has(dep)) {
        errors.push(
          `[intra-batch-dependency] Cannot merge ${pr.id} in the same batch as its dependency ${dep}`
        );
      }
    }
  }

  for (let i = 0; i < resolvedPrs.length; i += 1) {
    for (let j = i + 1; j < resolvedPrs.length; j += 1) {
      const refA = resolveGitRef(resolvedPrs[i].branch, remote, cwd);
      const refB = resolveGitRef(resolvedPrs[j].branch, remote, cwd);
      if (!refA || !refB) continue;
      const merge = runGitMergeTree(refA, refB, cwd);
      if (merge.status === 'conflict') {
        errors.push(
          `[intra-batch-conflict] ${resolvedPrs[i].id} x ${resolvedPrs[j].id} conflict on: ${merge.conflictingFiles.join(', ')}`
        );
      }
    }
  }
  return errors;
}

export function evaluateMergeGate(
  manifest: ReleaseTrainManifest,
  report: MergeTrainReport,
  targets: readonly string[],
  options: { readonly cwd?: string; readonly remote?: string } = {}
): MergeGateResult {
  const cwd = options.cwd ?? process.cwd();
  const remote = options.remote ?? 'origin';

  const allItems = indexReportItems(report);
  const byBranch = new Map(manifest.prs.map((pr) => [pr.branch, pr]));
  const byId = new Map(manifest.prs.map((pr) => [pr.id, pr]));

  const decisions: MergeGateDecision[] = [];
  const resolvedPrs: PrNode[] = [];

  for (const target of targets) {
    const pr = byId.get(target) ?? byBranch.get(target);
    const entry = pr ? allItems.get(pr.id) : undefined;
    const outcome = evaluateSingleTarget(target, pr, entry, manifest, report);
    decisions.push(outcome.decision);
    if (outcome.allowedPr) resolvedPrs.push(outcome.allowedPr);
  }

  const batchErrors = checkBatchInteractions(resolvedPrs, remote, cwd);
  return {
    ok: decisions.every((d) => d.allowed) && batchErrors.length === 0,
    decisions,
    batchErrors,
  };
}
