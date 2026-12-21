import {
  classify,
  diffInputs,
  loadPolicy,
  matchesGlob,
  type Lane,
  type Policy,
} from '../ci/autonomy-lanes.ts';

import {
  commitShaOf,
  isGitAncestor,
  resolveGitRef,
  runGitMergeTree,
  type GitMergeTreeResult,
} from './git-merge-tree.ts';
import {
  expectedLanesOf,
  type AutonomyLane,
  type PrNode,
  type ReleaseTrainManifest,
} from './release-train-schema.ts';

export { runGitMergeTree, type GitMergeTreeResult };

const VALIDATOR_ACTOR = 'release-train-validator';

export interface BranchInspection {
  readonly prId: string;
  readonly wave: string;
  readonly branch: string;
  readonly baseBranch: string;
  readonly exists: boolean;
  readonly resolvedRef: string | null;
  readonly resolvedBaseRef: string | null;
  readonly headSha: string | null;
  readonly touchedFiles: readonly string[];
  readonly hotFilesTouched: readonly string[];
  readonly baseMergeStatus: 'clean' | 'conflict' | 'error' | 'missing';
  readonly baseConflictFiles: readonly string[];
  readonly declaredLane: AutonomyLane;
  readonly actualLanes: readonly Lane[];
  readonly autonomyMismatch: boolean;
  readonly mismatchReasons: readonly string[];
}

export interface PairOverlap {
  readonly prA: string;
  readonly prB: string;
  readonly branchA: string;
  readonly branchB: string;
  readonly waveA: string;
  readonly waveB: string;
  readonly isStacked: boolean;
  readonly overlappingFiles: readonly string[];
  readonly hotFileOverlaps: readonly string[];
  readonly mergeStatus: 'clean' | 'conflict' | 'skipped-stacked' | 'error';
  readonly conflictingFiles: readonly string[];
  readonly error?: string;
}

export interface HotFileContention {
  readonly file: string;
  readonly matchedPattern: string;
  readonly prIds: readonly string[];
  readonly branches: readonly string[];
}

export interface ConflictMapSummary {
  readonly totalManifestPrs: number;
  readonly scopedPrs: number;
  readonly presentBranches: number;
  readonly missingBranches: number;
  readonly baseConflicts: number;
  readonly pairwiseChecked: number;
  readonly pairwiseConflicts: number;
  readonly pairwiseOverlaps: number;
  readonly hotFileCollisions: number;
  readonly autonomyMismatches: number;
  readonly gitErrors: number;
}

export interface ConflictMapReport {
  readonly manifestVersion: number;
  readonly repo: string;
  readonly waveFilter: string | null;
  readonly remote: string;
  readonly defaultBaseRef: string;
  readonly generatedAt: string;
  readonly summary: ConflictMapSummary;
  readonly branches: readonly BranchInspection[];
  readonly overlaps: readonly PairOverlap[];
  readonly hotFileContention: readonly HotFileContention[];
  readonly autonomyMismatches: readonly BranchInspection[];
}

export interface AnalyzeOptions {
  readonly cwd?: string;
  readonly remote?: string;
  readonly wave?: string;
  readonly policyPath?: string;
  readonly checkAllPairs?: boolean;
}

function matchHotPattern(file: string, patterns: readonly string[]): string | null {
  for (const pattern of patterns) {
    if (matchesGlob(file, pattern)) return pattern;
  }
  return null;
}

export function checkBranchAutonomy(
  pr: PrNode,
  diffRange: string,
  policy: Policy,
  cwd: string
): {
  readonly touchedFiles: readonly string[];
  readonly actualLanes: readonly Lane[];
  readonly autonomyMismatch: boolean;
  readonly mismatchReasons: readonly string[];
} {
  const diff = diffInputs(diffRange, cwd);
  const actualLanes = classify(diff.files, diff.changedLines, VALIDATOR_ACTOR, policy, {
    binaryFiles: diff.binaryFiles,
    imports: diff.imports,
  });
  const declared = new Set(expectedLanesOf(pr.autonomyLane));
  const mismatchReasons: string[] = [];

  for (const lane of actualLanes) {
    if (!declared.has(lane)) {
      mismatchReasons.push(
        `actual lane "${lane}" not covered by declared autonomyLane="${pr.autonomyLane}"`
      );
    }
  }
  if (actualLanes.includes('crisis') && !pr.crisisApprovalRequired) {
    mismatchReasons.push('actual crisis lane requires crisisApprovalRequired=true');
  }

  const touchedFiles = [...new Set([...diff.files, ...(diff.binaryFiles ?? [])])].sort();
  return {
    touchedFiles,
    actualLanes,
    autonomyMismatch: mismatchReasons.length > 0,
    mismatchReasons,
  };
}

interface InspectContext {
  readonly manifest: ReleaseTrainManifest;
  readonly defaultBaseRef: string;
  readonly remote: string;
  readonly policy: Policy;
  readonly cwd: string;
}

function inspectBranch(pr: PrNode, ctx: InspectContext): BranchInspection {
  const { manifest, defaultBaseRef, remote, policy, cwd } = ctx;
  const base = {
    prId: pr.id,
    wave: pr.wave,
    branch: pr.branch,
    baseBranch: pr.baseBranch,
    declaredLane: pr.autonomyLane,
  };
  const resolvedRef = resolveGitRef(pr.branch, remote, cwd);
  if (!resolvedRef) {
    return {
      ...base,
      exists: false,
      resolvedRef: null,
      resolvedBaseRef: null,
      headSha: null,
      touchedFiles: [],
      hotFilesTouched: [],
      baseMergeStatus: 'missing',
      baseConflictFiles: [],
      actualLanes: [],
      autonomyMismatch: false,
      mismatchReasons: [],
    };
  }

  const resolvedBaseRef =
    pr.baseBranch === manifest.defaultBase
      ? defaultBaseRef
      : (resolveGitRef(pr.baseBranch, remote, cwd) ?? defaultBaseRef);

  const headSha = commitShaOf(resolvedRef, cwd);
  const autonomy = checkBranchAutonomy(pr, `${resolvedBaseRef}...${resolvedRef}`, policy, cwd);
  const baseMerge = runGitMergeTree(resolvedBaseRef, resolvedRef, cwd);
  const hotFilesTouched = autonomy.touchedFiles.filter(
    (file) => matchHotPattern(file, manifest.hotFiles) !== null
  );

  return {
    ...base,
    exists: true,
    resolvedRef,
    resolvedBaseRef,
    headSha,
    touchedFiles: autonomy.touchedFiles,
    hotFilesTouched,
    baseMergeStatus: baseMerge.status,
    baseConflictFiles: baseMerge.conflictingFiles,
    actualLanes: autonomy.actualLanes,
    autonomyMismatch: autonomy.autonomyMismatch,
    mismatchReasons: autonomy.mismatchReasons,
  };
}

function buildHotFileContention(
  branches: readonly BranchInspection[],
  hotPatterns: readonly string[]
): readonly HotFileContention[] {
  const byFile = new Map<string, { pattern: string; prIds: string[]; branches: string[] }>();
  for (const branch of branches) {
    if (!branch.exists) continue;
    for (const file of branch.hotFilesTouched) {
      const pattern = matchHotPattern(file, hotPatterns);
      if (!pattern) continue;
      const entry = byFile.get(file) ?? { pattern, prIds: [], branches: [] };
      entry.prIds.push(branch.prId);
      entry.branches.push(branch.branch);
      byFile.set(file, entry);
    }
  }

  return [...byFile.entries()]
    .filter(([, entry]) => entry.prIds.length > 1)
    .map(([file, entry]) => ({
      file,
      matchedPattern: entry.pattern,
      prIds: entry.prIds,
      branches: entry.branches,
    }))
    .sort((a, b) => b.prIds.length - a.prIds.length || a.file.localeCompare(b.file));
}

function evaluatePair(
  a: BranchInspection,
  b: BranchInspection,
  hotPatterns: readonly string[],
  checkAllPairs: boolean,
  cwd: string
): { overlap: PairOverlap | null; checked: boolean; gitError: boolean } {
  const refA = a.resolvedRef;
  const refB = b.resolvedRef;
  if (!refA || !refB) return { overlap: null, checked: false, gitError: false };

  const filesB = new Set(b.touchedFiles);
  const overlappingFiles = a.touchedFiles.filter((file) => filesB.has(file));
  const hotFileOverlaps = overlappingFiles.filter(
    (file) => matchHotPattern(file, hotPatterns) !== null
  );
  const stacked =
    a.baseBranch === b.branch ||
    b.baseBranch === a.branch ||
    isGitAncestor(refA, refB, cwd) ||
    isGitAncestor(refB, refA, cwd);

  const pairBase = {
    prA: a.prId,
    prB: b.prId,
    branchA: a.branch,
    branchB: b.branch,
    waveA: a.wave,
    waveB: b.wave,
    overlappingFiles,
    hotFileOverlaps,
  };

  if (stacked) {
    return {
      overlap:
        overlappingFiles.length > 0
          ? { ...pairBase, isStacked: true, mergeStatus: 'skipped-stacked', conflictingFiles: [] }
          : null,
      checked: false,
      gitError: false,
    };
  }

  const sameWave = a.wave === b.wave;
  if (!checkAllPairs && !sameWave && overlappingFiles.length === 0) {
    return { overlap: null, checked: false, gitError: false };
  }

  const merge = runGitMergeTree(refA, refB, cwd);
  const gitError = merge.status === 'error';
  if (merge.status === 'clean' && overlappingFiles.length === 0) {
    return { overlap: null, checked: true, gitError: false };
  }

  return {
    overlap: {
      ...pairBase,
      isStacked: false,
      mergeStatus: merge.status,
      conflictingFiles: merge.conflictingFiles,
      ...(merge.error ? { error: merge.error } : {}),
    },
    checked: true,
    gitError,
  };
}

function evaluateAllPairs(
  present: readonly BranchInspection[],
  hotPatterns: readonly string[],
  checkAllPairs: boolean,
  cwd: string
): {
  readonly overlaps: PairOverlap[];
  readonly pairwiseChecked: number;
  readonly gitErrors: number;
} {
  const overlaps: PairOverlap[] = [];
  let pairwiseChecked = 0;
  let gitErrors = 0;

  for (let i = 0; i < present.length; i += 1) {
    for (let j = i + 1; j < present.length; j += 1) {
      const pair = evaluatePair(present[i], present[j], hotPatterns, checkAllPairs, cwd);
      if (pair.checked) pairwiseChecked += 1;
      if (pair.gitError) gitErrors += 1;
      if (pair.overlap) overlaps.push(pair.overlap);
    }
  }
  return { overlaps, pairwiseChecked, gitErrors };
}

export function analyzeConflictMap(
  manifest: ReleaseTrainManifest,
  options: AnalyzeOptions = {}
): ConflictMapReport {
  const cwd = options.cwd ?? process.cwd();
  const remote = options.remote ?? 'origin';
  const waveFilter = options.wave ?? null;
  const checkAllPairs = options.checkAllPairs ?? false;
  const policy = loadPolicy(options.policyPath);

  if (waveFilter && !manifest.waves.some((w) => w.id === waveFilter)) {
    throw new Error(`Unknown wave "${waveFilter}" in release-train manifest`);
  }

  const defaultBaseRef = resolveGitRef(manifest.defaultBase, remote, cwd);
  if (!defaultBaseRef) {
    throw new Error(
      `Default base branch "${manifest.defaultBase}" not found (remote="${remote || 'local'}")`
    );
  }

  const scopedPrs = waveFilter ? manifest.prs.filter((pr) => pr.wave === waveFilter) : manifest.prs;
  const inspectCtx: InspectContext = { manifest, defaultBaseRef, remote, policy, cwd };
  const branches = scopedPrs.map((pr) => inspectBranch(pr, inspectCtx));
  const present = branches.filter((b) => b.exists);

  const pairResults = evaluateAllPairs(present, manifest.hotFiles, checkAllPairs, cwd);
  const baseErrors = present.filter((b) => b.baseMergeStatus === 'error').length;
  const hotFileContention = buildHotFileContention(present, manifest.hotFiles);
  const autonomyMismatches = present.filter((b) => b.autonomyMismatch);
  const nonStackedOverlaps = pairResults.overlaps.filter((o) => !o.isStacked);
  const pairwiseConflicts = nonStackedOverlaps.filter((o) => o.mergeStatus === 'conflict').length;
  const baseConflicts = present.filter((b) => b.baseConflictFiles.length > 0).length;

  return {
    manifestVersion: manifest.version,
    repo: manifest.repo,
    waveFilter,
    remote: remote || 'local',
    defaultBaseRef,
    generatedAt: new Date().toISOString(),
    summary: {
      totalManifestPrs: manifest.prs.length,
      scopedPrs: scopedPrs.length,
      presentBranches: present.length,
      missingBranches: scopedPrs.length - present.length,
      baseConflicts,
      pairwiseChecked: pairResults.pairwiseChecked,
      pairwiseConflicts,
      pairwiseOverlaps: nonStackedOverlaps.length,
      hotFileCollisions: hotFileContention.length,
      autonomyMismatches: autonomyMismatches.length,
      gitErrors: baseErrors + pairResults.gitErrors,
    },
    branches,
    overlaps: pairResults.overlaps,
    hotFileContention,
    autonomyMismatches,
  };
}
