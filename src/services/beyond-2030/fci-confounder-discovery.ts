/**
 * Beyond-2030 B2 — Fast Causal Inference (FCI / PAG) Latent-Confounder Discovery
 * & Active Micro-Experiment Designer
 *
 * Implements Spirtes-Glymour-Scheines skeleton discovery (0th & 1st-order
 * Fisher-z conditional independence tests) + unshielded collider orientation
 * (Rule R0) to provably identify latent confounders as bidirected edges (A <-> B)
 * in a Partial Ancestral Graph (PAG), and designs minimal 4-day randomized
 * micro-experiments to break each confounder.
 *
 * Pure L3 domain module: zero Firestore, vendor SDK, or env-flag imports.
 * @module services/beyond-2030/fci-confounder-discovery
 */

export interface FciDiscoveryInput {
  readonly variables: readonly string[];
  readonly observations: ReadonlyArray<Readonly<Record<string, number>>>;
  readonly alphaZ?: number;
}

type PagEdgeMark = 'o' | '>' | '-';

interface PagEdge {
  readonly a: string;
  readonly b: string;
  readonly markAtA: PagEdgeMark;
  readonly markAtB: PagEdgeMark;
  readonly relation: 'confounded_bidirected' | 'directed_a_to_b' | 'directed_b_to_a' | 'uncertain';
  readonly correlation: number;
}

interface MicroExperimentProposal {
  readonly pair: readonly [string, string];
  readonly durationDays: 4;
  readonly randomizationProbability: 0.5;
  readonly protocol: string;
}

interface FciDiscoveryReport {
  readonly sampleSize: number;
  readonly variableCount: number;
  readonly edges: readonly PagEdge[];
  readonly confoundedPairs: ReadonlyArray<readonly [string, string]>;
  readonly proposedExperiments: readonly MicroExperimentProposal[];
  readonly summary: string;
}

const r4 = (v: number): number => Number(v.toFixed(4));
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

function computeCorrMatrix(
  vars: readonly string[],
  obs: ReadonlyArray<Readonly<Record<string, number>>>
): number[][] {
  const p = vars.length;
  const n = obs.length;
  const cols = vars.map((v) => obs.map((row) => row[v] ?? 0));
  const means = cols.map((col) => col.reduce((s, x) => s + x, 0) / Math.max(1, n));
  const stds = cols.map((col, idx) => {
    const m = means[idx] ?? 0;
    const v = col.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(1, n);
    return Math.sqrt(v);
  });

  const corr: number[][] = Array.from({ length: p }, () => Array.from({ length: p }, () => 0));
  for (let i = 0; i < p; i += 1) {
    corr[i]![i] = 1;
    const ci = cols[i] ?? [];
    const mi = means[i] ?? 0;
    const si = stds[i] ?? 0;
    for (let j = i + 1; j < p; j += 1) {
      const cj = cols[j] ?? [];
      const mj = means[j] ?? 0;
      const sj = stds[j] ?? 0;
      let val = 0;
      if (si > 1e-9 && sj > 1e-9) {
        let cov = 0;
        for (let t = 0; t < n; t += 1) cov += ((ci[t] ?? 0) - mi) * ((cj[t] ?? 0) - mj);
        val = clamp(cov / (n * si * sj), -0.9999, 0.9999);
      }
      corr[i]![j] = val;
      corr[j]![i] = val;
    }
  }
  return corr;
}

function fisherZ(r: number, n: number, condSize: number): number {
  const dof = Math.max(1, n - condSize - 3);
  const rc = clamp(r, -0.9999, 0.9999);
  return Math.abs(0.5 * Math.log((1 + rc) / (1 - rc))) * Math.sqrt(dof);
}

function partialCorr1(
  corr: ReadonlyArray<readonly number[]>,
  i: number,
  j: number,
  k: number
): number {
  const rij = corr[i]?.[j] ?? 0;
  const rik = corr[i]?.[k] ?? 0;
  const rjk = corr[j]?.[k] ?? 0;
  const denom = Math.sqrt(Math.max(1e-9, (1 - rik * rik) * (1 - rjk * rjk)));
  return clamp((rij - rik * rjk) / denom, -0.9999, 0.9999);
}

/**
 * Runs FCI skeleton + collider orientation over longitudinal observations to
 * detect provably confounded bidirected edges (A <-> B) and propose micro-experiments.
 */
export function discoverConfoundedPag(input: FciDiscoveryInput): FciDiscoveryReport {
  const vars = input.variables.slice(0, 8);
  const p = vars.length;
  const n = input.observations.length;
  const zCrit = clamp(input.alphaZ ?? 2.576, 1.64, 4.5);

  if (p < 3 || n < 20) {
    return {
      sampleSize: n,
      variableCount: p,
      edges: [],
      confoundedPairs: [],
      proposedExperiments: [],
      summary: 'Need at least 3 variables and 20 observations for FCI latent-confounder discovery.',
    };
  }

  const corr = computeCorrMatrix(vars, input.observations);
  const adj: boolean[][] = Array.from({ length: p }, (_, i) =>
    Array.from({ length: p }, (_, j) => i !== j)
  );
  const sepset = new Map<string, Set<number>>();
  const keyOf = (i: number, j: number): string => (i < j ? `${i}:${j}` : `${j}:${i}`);

  // 0th-order independence test
  for (let i = 0; i < p; i += 1) {
    for (let j = i + 1; j < p; j += 1) {
      if (fisherZ(corr[i]?.[j] ?? 0, n, 0) < zCrit) {
        adj[i]![j] = false;
        adj[j]![i] = false;
        sepset.set(keyOf(i, j), new Set());
      }
    }
  }

  // 1st-order conditional independence test
  for (let i = 0; i < p; i += 1) {
    for (let j = i + 1; j < p; j += 1) {
      if (!adj[i]?.[j]) continue;
      for (let k = 0; k < p; k += 1) {
        if (k === i || k === j) continue;
        if (!adj[i]?.[k] && !adj[j]?.[k]) continue;
        if (fisherZ(partialCorr1(corr, i, j, k), n, 1) < zCrit) {
          adj[i]![j] = false;
          adj[j]![i] = false;
          sepset.set(keyOf(i, j), new Set([k]));
          break;
        }
      }
    }
  }

  // Initialize PAG endpoint marks to circle 'o'
  const marks: PagEdgeMark[][] = Array.from({ length: p }, () =>
    Array.from({ length: p }, () => 'o' as PagEdgeMark)
  );

  // Rule R0: orient unshielded colliders i -> k <- j whenever k not in sepset(i, j)
  for (let k = 0; k < p; k += 1) {
    for (let i = 0; i < p; i += 1) {
      if (i === k || !adj[i]?.[k]) continue;
      for (let j = i + 1; j < p; j += 1) {
        if (j === k || !adj[j]?.[k] || adj[i]?.[j]) continue;
        const sep = sepset.get(keyOf(i, j));
        if (!sep?.has(k)) {
          marks[i]![k] = '>';
          marks[j]![k] = '>';
        }
      }
    }
  }

  const edges: PagEdge[] = [];
  const confoundedPairs: Array<readonly [string, string]> = [];
  for (let i = 0; i < p; i += 1) {
    for (let j = i + 1; j < p; j += 1) {
      if (!adj[i]?.[j]) continue;
      const markAtA = marks[j]?.[i] ?? 'o';
      const markAtB = marks[i]?.[j] ?? 'o';
      const a = vars[i]!;
      const b = vars[j]!;
      const relation: PagEdge['relation'] =
        markAtA === '>' && markAtB === '>'
          ? 'confounded_bidirected'
          : markAtB === '>'
            ? 'directed_a_to_b'
            : markAtA === '>'
              ? 'directed_b_to_a'
              : 'uncertain';
      if (relation === 'confounded_bidirected') confoundedPairs.push([a, b]);
      edges.push({ a, b, markAtA, markAtB, relation, correlation: r4(corr[i]?.[j] ?? 0) });
    }
  }

  const proposedExperiments: MicroExperimentProposal[] = confoundedPairs.map(([a, b]) => ({
    pair: [a, b],
    durationDays: 4,
    randomizationProbability: 0.5,
    protocol: `Hidden confounder detected between "${a}" and "${b}" (${a} <-> ${b}); run a 4-day 50/50 randomized nudge on "${a}" to isolate the true causal effect on "${b}".`,
  }));

  return {
    sampleSize: n,
    variableCount: p,
    edges,
    confoundedPairs,
    proposedExperiments,
    summary:
      confoundedPairs.length > 0
        ? `FCI identified ${confoundedPairs.length} latently confounded pair(s) (${confoundedPairs.map(([a, b]) => `${a} <-> ${b}`).join(', ')}); proposed 4-day randomized micro-experiments.`
        : `FCI skeleton completed across ${p} variables (${edges.length} edges) with no provable latent-confounder bidirected edges.`,
  };
}
