import type { Lane } from '../ci/autonomy-lanes.ts';

import {
  linkHostNodeModules,
  mergeBranchesSequentially,
  syncGeneratedListsInWorktree,
  withEphemeralWorktree,
} from './wave-ephemeral-worktree.ts';
import type {
  BisectionFinding,
  GateName,
  GateRunner,
  TargetBranch,
} from './wave-integration-types.ts';

export interface BisectGateParams {
  readonly gate: GateName;
  readonly branches: readonly TargetBranch[];
  readonly baseRef: string;
  readonly baseSha: string;
  readonly repoDir: string;
  readonly gateRunner: GateRunner;
  readonly policyPath?: string;
  readonly expectedLanes?: readonly Lane[];
  readonly tmpRoot?: string;
}

interface ProbeHarness {
  readonly passes: (subset: readonly TargetBranch[]) => boolean;
  readonly getProbeCount: () => number;
}

function createProbeHarness(params: BisectGateParams): ProbeHarness {
  const cache = new Map<string, boolean>();
  let probesRun = 0;

  const passes = (subset: readonly TargetBranch[]): boolean => {
    if (subset.length === 0) return true;
    const key = subset.map((b) => b.branch).join('\0');
    const cached = cache.get(key);
    if (cached !== undefined) return cached;

    probesRun += 1;
    const run = withEphemeralWorktree(
      params.repoDir,
      params.baseSha,
      (handle) => {
        const merged = mergeBranchesSequentially(handle.worktreeDir, subset);
        if (!merged.ok) return false;
        linkHostNodeModules(params.repoDir, handle);
        syncGeneratedListsInWorktree(params.repoDir, handle.worktreeDir);
        const result = params.gateRunner({
          gate: params.gate,
          worktreeDir: handle.worktreeDir,
          sourceRepoDir: params.repoDir,
          baseRef: params.baseRef,
          baseSha: params.baseSha,
          mergedBranches: subset,
          policyPath: params.policyPath,
          expectedLanes: params.expectedLanes,
        });
        return result.status !== 'failed';
      },
      { tmpRoot: params.tmpRoot }
    );

    cache.set(key, run.value);
    return run.value;
  };

  return { passes, getProbeCount: () => probesRun };
}

function preserveOrder(
  subset: readonly TargetBranch[],
  orderIndex: ReadonlyMap<string, number>
): TargetBranch[] {
  return [...subset].sort(
    (a, b) => (orderIndex.get(a.branch) ?? 0) - (orderIndex.get(b.branch) ?? 0)
  );
}

/**
 * Narrows `candidates` while keeping `fixedContext` merged alongside it so that
 * `candidates ∪ fixedContext` remains failing.
 */
function narrowWithContext(
  candidates: readonly TargetBranch[],
  fixedContext: readonly TargetBranch[],
  orderIndex: ReadonlyMap<string, number>,
  harness: ProbeHarness
): readonly TargetBranch[] {
  let current = [...candidates];
  while (current.length > 1) {
    const mid = Math.floor(current.length / 2);
    const left = current.slice(0, mid);
    const right = current.slice(mid);

    if (!harness.passes(preserveOrder([...left, ...fixedContext], orderIndex))) {
      current = left;
      continue;
    }
    if (!harness.passes(preserveOrder([...right, ...fixedContext], orderIndex))) {
      current = right;
      continue;
    }
    break;
  }
  return current;
}

/**
 * Greedy 1-minimal pruning: removes any single branch whose removal still reproduces
 * the gate failure, guaranteeing a minimal failing branch or branch-pair/tuple.
 */
function pruneToMinimal(
  failingSet: readonly TargetBranch[],
  harness: ProbeHarness
): readonly TargetBranch[] {
  let current = [...failingSet];
  let idx = 0;
  while (idx < current.length && current.length > 1) {
    const withoutIdx = [...current.slice(0, idx), ...current.slice(idx + 1)];
    if (!harness.passes(withoutIdx)) {
      current = withoutIdx;
    } else {
      idx += 1;
    }
  }
  return current;
}

/**
 * Isolates the exact minimal failing branch or offending branch pair `(branchA, branchB)`
 * responsible for a combined semantic gate failure using binary split + context narrowing
 * + 1-minimal pruning. Every probe executes inside a fresh ephemeral worktree.
 */
export function bisectFailingGate(params: BisectGateParams): BisectionFinding {
  const { gate, branches } = params;
  if (branches.length === 0) {
    return {
      gate,
      kind: 'unresolved',
      offendingBranches: [],
      detail: 'No target branches available for bisection',
      probesRun: 0,
    };
  }
  if (branches.length === 1) {
    return {
      gate,
      kind: 'single-branch',
      offendingBranches: [branches[0].branch],
      detail: `Gate "${gate}" fails on single branch "${branches[0].branch}"`,
      probesRun: 0,
    };
  }

  const orderIndex = new Map(branches.map((b, i) => [b.branch, i]));
  const harness = createProbeHarness(params);

  let current: readonly TargetBranch[] = [...branches];
  while (current.length > 1) {
    const mid = Math.floor(current.length / 2);
    const left = current.slice(0, mid);
    const right = current.slice(mid);

    if (!harness.passes(left)) {
      current = left;
      continue;
    }
    if (!harness.passes(right)) {
      current = right;
      continue;
    }

    // Neither half fails alone: cross-branch interaction spans `left` and `right`.
    const narrowedLeft = narrowWithContext(left, right, orderIndex, harness);
    const narrowedRight = narrowWithContext(right, narrowedLeft, orderIndex, harness);
    current = preserveOrder([...narrowedLeft, ...narrowedRight], orderIndex);
    break;
  }

  const minimal = pruneToMinimal(current, harness);
  if (minimal.length === 1 && harness.passes(minimal)) {
    return {
      gate,
      kind: 'unresolved',
      offendingBranches: [],
      detail: `Gate "${gate}" failure could not be reproduced during bisection`,
      probesRun: harness.getProbeCount(),
    };
  }

  const names = minimal.map((b) => b.branch);
  if (names.length === 1) {
    return {
      gate,
      kind: 'single-branch',
      offendingBranches: names,
      detail: `Gate "${gate}" fails on branch "${names[0]}"`,
      probesRun: harness.getProbeCount(),
    };
  }
  if (names.length === 2) {
    return {
      gate,
      kind: 'branch-pair',
      offendingBranches: names,
      detail: `Gate "${gate}" fails due to interaction between (${names[0]}, ${names[1]})`,
      probesRun: harness.getProbeCount(),
    };
  }
  return {
    gate,
    kind: 'multi-branch',
    offendingBranches: names,
    detail: `Gate "${gate}" fails due to multi-branch interaction: [${names.join(', ')}]`,
    probesRun: harness.getProbeCount(),
  };
}
