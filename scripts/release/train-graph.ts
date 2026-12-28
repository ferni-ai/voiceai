import type { BranchGitSnapshot } from './git-train-ops.ts';
import type { PrNode, ReleaseTrainManifest, WaveNode } from './release-train-schema.ts';
import type { FirestoreIndexGuard } from './train-types.ts';

export function collectTransitive(
  seeds: readonly string[],
  neighborsOf: (id: string) => readonly string[]
): readonly string[] {
  const visited = new Set<string>();
  const queue = [...seeds];
  while (queue.length > 0) {
    const cur = queue.shift();
    if (!cur || visited.has(cur)) continue;
    visited.add(cur);
    for (const next of neighborsOf(cur)) {
      if (!visited.has(next)) queue.push(next);
    }
  }
  return [...visited];
}

export function collectTransitiveWaveDeps(
  waveId: string,
  wavesById: ReadonlyMap<string, WaveNode>
): readonly string[] {
  const deps = [
    ...collectTransitive(
      wavesById.get(waveId)?.dependsOnWaves ?? [],
      (id) => wavesById.get(id)?.dependsOnWaves ?? []
    ),
  ];
  return deps.sort((a, b) => (wavesById.get(a)?.order ?? 0) - (wavesById.get(b)?.order ?? 0));
}

export interface DependencyMaps {
  readonly byId: ReadonlyMap<string, PrNode>;
  readonly directDepsById: ReadonlyMap<string, readonly string[]>;
  readonly transitiveDepsById: ReadonlyMap<string, readonly string[]>;
  readonly unmergedByWave: ReadonlyMap<string, readonly string[]>;
}

export function buildDependencyMaps(
  manifest: ReleaseTrainManifest,
  orderedPrs: readonly PrNode[],
  snapshots: ReadonlyMap<string, BranchGitSnapshot>
): DependencyMaps {
  const byId = new Map(orderedPrs.map((pr) => [pr.id, pr]));
  const byBranch = new Map(orderedPrs.map((pr) => [pr.branch, pr]));
  const directDepsById = new Map<string, readonly string[]>(
    orderedPrs.map((pr) => {
      const deps = new Set<string>(pr.dependsOn);
      const parent = pr.baseBranch !== manifest.defaultBase ? byBranch.get(pr.baseBranch) : null;
      if (parent) deps.add(parent.id);
      return [pr.id, [...deps]];
    })
  );
  const transitiveDepsById = new Map(
    orderedPrs.map((pr) => [
      pr.id,
      collectTransitive(directDepsById.get(pr.id) ?? [], (id) => directDepsById.get(id) ?? []),
    ])
  );
  const unmergedByWave = new Map<string, string[]>();
  for (const pr of orderedPrs) {
    if (!snapshots.get(pr.id)?.merged) {
      const list = unmergedByWave.get(pr.wave) ?? [];
      list.push(pr.id);
      unmergedByWave.set(pr.wave, list);
    }
  }
  return { byId, directDepsById, transitiveDepsById, unmergedByWave };
}

export function buildFirestoreIndexGuards(
  orderedPrs: readonly PrNode[],
  transitiveDepsById: ReadonlyMap<string, readonly string[]>,
  snapshots: ReadonlyMap<string, BranchGitSnapshot>,
  firestoreIndexesDeployed: ReadonlySet<string>
): readonly FirestoreIndexGuard[] {
  return orderedPrs
    .filter((pr) => pr.requiresFirestoreIndexDeployFirst)
    .map((pr) => {
      const merged = snapshots.get(pr.id)?.merged ?? false;
      const indexDeployed = firestoreIndexesDeployed.has(pr.id);
      const dependentPrIds = orderedPrs
        .filter((other) => (transitiveDepsById.get(other.id) ?? []).includes(pr.id))
        .map((other) => other.id);
      const guardStatus: FirestoreIndexGuard['guardStatus'] =
        merged && indexDeployed
          ? 'satisfied'
          : merged
            ? 'deploy-indexes-now'
            : 'merge-index-pr-first';
      return {
        indexPrId: pr.id,
        branch: pr.branch,
        wave: pr.wave,
        merged,
        indexDeployed,
        dependentPrIds,
        guardStatus,
      };
    });
}
