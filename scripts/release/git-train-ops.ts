import { spawnSync } from 'node:child_process';

import { commitShaOf, isGitAncestor, resolveGitRef, runGitMergeTree } from './git-merge-tree.ts';
import type { ReleaseTrainManifest } from './release-train-schema.ts';

const GIT_MAX_BUFFER = 64 * 1024 * 1024;

export type MergeDetectionKind = 'ancestry' | 'squash' | 'pr-state' | null;

export interface BranchGitSnapshot {
  readonly prId: string;
  readonly branch: string;
  readonly exists: boolean;
  readonly resolvedRef: string | null;
  readonly headSha: string | null;
  readonly merged: boolean;
  readonly mergedBy: MergeDetectionKind;
  readonly baseMergeStatus: 'clean' | 'conflict' | 'error' | 'missing';
  readonly baseConflictFiles: readonly string[];
  readonly error?: string;
}

export interface InspectBranchParams {
  readonly prId: string;
  readonly branch: string;
  readonly remote: string;
  readonly mainRef: string;
  readonly mainTreeOid: string | null;
  readonly cwd: string;
}

interface GitRunResult {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

function runGit(args: readonly string[], cwd: string): GitRunResult {
  const res = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: GIT_MAX_BUFFER,
  });
  return {
    status: res.status ?? 128,
    stdout: res.stdout ?? '',
    stderr: res.stderr ?? (res.error ? res.error.message : ''),
  };
}

export function treeOidOf(ref: string, cwd: string): string | null {
  const res = runGit(['rev-parse', '--verify', '--quiet', `${ref}^{tree}`], cwd);
  return res.status === 0 ? res.stdout.trim() : null;
}

export function mergeBaseOf(refA: string, refB: string, cwd: string): string | null {
  const res = runGit(['merge-base', refA, refB], cwd);
  return res.status === 0 ? res.stdout.trim() : null;
}

function hasNonEmptyNetDiff(mainRef: string, branchRef: string, cwd: string): boolean {
  const mergeBase = mergeBaseOf(mainRef, branchRef, cwd);
  const branchTree = treeOidOf(branchRef, cwd);
  const baseTree = mergeBase ? treeOidOf(mergeBase, cwd) : null;
  return Boolean(branchTree && baseTree && branchTree !== baseTree);
}

/**
 * Inspects a single branch ref against `mainRef` strictly read-only.
 *
 * Detects both regular merges (`git merge-base --is-ancestor`) and squash/rebase
 * merges (via `git merge-tree --write-tree` producing a tree identical to `mainRef`
 * for a branch with non-empty net diff from its merge-base).
 */
export function inspectBranchAgainstMain(params: InspectBranchParams): BranchGitSnapshot {
  const { prId, branch, remote, mainRef, mainTreeOid, cwd } = params;
  const resolvedRef = resolveGitRef(branch, remote, cwd);
  if (!resolvedRef) {
    return {
      prId,
      branch,
      exists: false,
      resolvedRef: null,
      headSha: null,
      merged: false,
      mergedBy: null,
      baseMergeStatus: 'missing',
      baseConflictFiles: [],
    };
  }

  const headSha = commitShaOf(resolvedRef, cwd);
  if (!headSha) {
    return {
      prId,
      branch,
      exists: true,
      resolvedRef,
      headSha: null,
      merged: false,
      mergedBy: null,
      baseMergeStatus: 'error',
      baseConflictFiles: [],
      error: `Unable to resolve commit SHA for "${resolvedRef}"`,
    };
  }

  if (isGitAncestor(resolvedRef, mainRef, cwd)) {
    return {
      prId,
      branch,
      exists: true,
      resolvedRef,
      headSha,
      merged: true,
      mergedBy: 'ancestry',
      baseMergeStatus: 'clean',
      baseConflictFiles: [],
    };
  }

  const merge = runGitMergeTree(mainRef, resolvedRef, cwd);
  if (
    merge.status === 'clean' &&
    mainTreeOid &&
    merge.treeOid === mainTreeOid &&
    hasNonEmptyNetDiff(mainRef, resolvedRef, cwd)
  ) {
    return {
      prId,
      branch,
      exists: true,
      resolvedRef,
      headSha,
      merged: true,
      mergedBy: 'squash',
      baseMergeStatus: 'clean',
      baseConflictFiles: [],
    };
  }

  return {
    prId,
    branch,
    exists: true,
    resolvedRef,
    headSha,
    merged: false,
    mergedBy: null,
    baseMergeStatus: merge.status,
    baseConflictFiles: merge.conflictingFiles,
    ...(merge.error ? { error: merge.error } : {}),
  };
}

export function buildManifestSnapshots(
  manifest: ReleaseTrainManifest,
  remote: string,
  defaultBaseRef: string,
  mergedOverrideBranches: ReadonlySet<string>,
  cwd: string
): ReadonlyMap<string, BranchGitSnapshot> {
  const mainTreeOid = treeOidOf(defaultBaseRef, cwd);
  const snapshots = new Map<string, BranchGitSnapshot>();
  for (const pr of manifest.prs) {
    const raw = inspectBranchAgainstMain({
      prId: pr.id,
      branch: pr.branch,
      remote,
      mainRef: defaultBaseRef,
      mainTreeOid,
      cwd,
    });
    if (mergedOverrideBranches.has(pr.branch) && !raw.merged) {
      snapshots.set(pr.id, {
        ...raw,
        merged: true,
        mergedBy: 'pr-state',
        baseMergeStatus: 'clean',
        baseConflictFiles: [],
      });
    } else {
      snapshots.set(pr.id, raw);
    }
  }
  return snapshots;
}
