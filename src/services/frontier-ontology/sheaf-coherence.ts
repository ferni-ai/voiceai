/**
 * Cellular Sheaf Coherence Engine over Life Domains.
 *
 * Models each life domain (work, health, family, finance, growth, relationships)
 * as a local vector stalk and cross-domain commitments/budgets as linear
 * restriction maps. Computes the exact sheaf Laplacian Dirichlet energy to
 * localize structural obstructions (value-behavior drift, impossible schedules,
 * cognitive dissonance) and computes minimal sheaf-diffusion rebalances.
 *
 * Pure L3 domain module: zero Firestore, vendor SDK, or env-flag imports.
 *
 * @module memory/ontology/domain/sheaf-coherence
 */

export interface DomainStalk {
  readonly domain: string;
  /** Local state vector (e.g. [weeklyHours, priority01, energyCost01]). */
  readonly state: readonly number[];
  /** Optional per-coordinate flexibility in [0, 1] for rebalance suggestions. */
  readonly flexibility?: readonly number[];
}

type SheafEdgeMode = 'equality' | 'upper_bound';

export interface SheafConstraintEdge {
  readonly id: string;
  readonly label: string;
  readonly sourceDomain: string;
  readonly targetDomain: string;
  /** Restriction matrix F_{u <- e}: maps source stalk -> edge stalk. */
  readonly sourceMap: readonly (readonly number[])[];
  /** Restriction matrix F_{v <- e}: maps target stalk -> edge stalk. */
  readonly targetMap: readonly (readonly number[])[];
  /** Optional affine target vector b_e on the edge stalk. */
  readonly offset?: readonly number[];
  /** 'equality': ||F_u x_u - F_v x_v - b||^2; 'upper_bound': ||max(0, F_u x_u + F_v x_v - b)||^2. */
  readonly mode?: SheafEdgeMode;
  readonly weight?: number;
}

interface SheafObstruction {
  readonly edgeId: string;
  readonly label: string;
  readonly sourceDomain: string;
  readonly targetDomain: string;
  readonly energy: number;
  readonly residual: readonly number[];
  readonly severity: 'aligned' | 'tension' | 'obstruction';
}

interface SheafRebalanceDelta {
  readonly domain: string;
  readonly delta: readonly number[];
  readonly projectedState: readonly number[];
}

interface SheafCoherenceReport {
  readonly totalEnergy: number;
  readonly coherent: boolean;
  readonly obstructions: readonly SheafObstruction[];
  readonly suggestedRebalance: readonly SheafRebalanceDelta[];
  readonly summary: string;
}

const ALIGNED_EPS = 1e-4;
const OBSTRUCTION_THRESHOLD = 0.25;

function matVec(matrix: readonly (readonly number[])[], vec: readonly number[]): number[] {
  return matrix.map((row) => {
    let acc = 0;
    const len = Math.min(row.length, vec.length);
    for (let i = 0; i < len; i++) {
      acc += (row[i] ?? 0) * (vec[i] ?? 0);
    }
    return acc;
  });
}

function matTransposeVec(
  matrix: readonly (readonly number[])[],
  vec: readonly number[],
  cols: number
): number[] {
  const out = new Array<number>(cols).fill(0);
  for (let r = 0; r < matrix.length; r++) {
    const row = matrix[r];
    const vr = vec[r] ?? 0;
    if (!row || vr === 0) continue;
    const len = Math.min(row.length, cols);
    for (let c = 0; c < len; c++) {
      out[c] = (out[c] ?? 0) + (row[c] ?? 0) * vr;
    }
  }
  return out;
}

function computeEdgeResidual(
  edge: SheafConstraintEdge,
  sourceState: readonly number[],
  targetState: readonly number[]
): number[] {
  const fu = matVec(edge.sourceMap, sourceState);
  const fv = matVec(edge.targetMap, targetState);
  const dim = Math.max(fu.length, fv.length, edge.offset?.length ?? 0);
  const mode = edge.mode ?? 'equality';
  const res = new Array<number>(dim).fill(0);
  for (let i = 0; i < dim; i++) {
    const u = fu[i] ?? 0;
    const v = fv[i] ?? 0;
    const b = edge.offset?.[i] ?? 0;
    if (mode === 'upper_bound') {
      const excess = u + v - b;
      res[i] = excess > 0 ? excess : 0;
    } else {
      res[i] = u - v - b;
    }
  }
  return res;
}

function normSq(vec: readonly number[]): number {
  let sum = 0;
  for (const v of vec) sum += v * v;
  return sum;
}

function buildHumanSummary(totalEnergy: number, obstructions: readonly SheafObstruction[]): string {
  const top = obstructions[0];
  if (totalEnergy <= ALIGNED_EPS || !top || top.severity === 'aligned') {
    return 'Your current commitments across life domains fit together cleanly.';
  }
  const activeCount = obstructions.filter((o) => o.severity !== 'aligned').length;
  return `Found ${activeCount} tension point${activeCount === 1 ? '' : 's'}, led by ${top.label} between ${top.sourceDomain} and ${top.targetDomain}.`;
}

/**
 * Evaluates cellular sheaf Dirichlet energy over all constraint edges and runs
 * bounded sheaf-Laplacian diffusion steps to suggest minimal domain rebalances.
 */
export function evaluateSheafCoherence(
  stalks: readonly DomainStalk[],
  edges: readonly SheafConstraintEdge[],
  rebalanceSteps = 12,
  stepSize = 0.15
): SheafCoherenceReport {
  const stalkMap = new Map<string, DomainStalk>();
  for (const s of stalks) stalkMap.set(s.domain, s);

  const obstructions: SheafObstruction[] = [];
  let totalEnergy = 0;

  for (const edge of edges) {
    const src = stalkMap.get(edge.sourceDomain);
    const dst = stalkMap.get(edge.targetDomain);
    if (!src || !dst) continue;
    const weight = Math.max(0, edge.weight ?? 1);
    const residual = computeEdgeResidual(edge, src.state, dst.state);
    const energy = weight * normSq(residual);
    totalEnergy += energy;
    const severity: SheafObstruction['severity'] =
      energy <= ALIGNED_EPS
        ? 'aligned'
        : energy >= OBSTRUCTION_THRESHOLD
          ? 'obstruction'
          : 'tension';
    obstructions.push({
      edgeId: edge.id,
      label: edge.label,
      sourceDomain: edge.sourceDomain,
      targetDomain: edge.targetDomain,
      energy,
      residual,
      severity,
    });
  }

  obstructions.sort((a, b) => b.energy - a.energy);

  // Bounded sheaf-Laplacian diffusion over flexible coordinates to propose minimal adjustments.
  const working = new Map<string, number[]>();
  for (const s of stalks) working.set(s.domain, [...s.state]);

  const clampedSteps = Math.max(0, Math.min(50, Math.floor(rebalanceSteps)));
  const eta = Math.max(0.01, Math.min(0.5, stepSize));

  for (let step = 0; step < clampedSteps; step++) {
    const grads = new Map<string, number[]>();
    for (const s of stalks) grads.set(s.domain, new Array<number>(s.state.length).fill(0));

    for (const edge of edges) {
      const uVec = working.get(edge.sourceDomain);
      const vVec = working.get(edge.targetDomain);
      const uGrad = grads.get(edge.sourceDomain);
      const vGrad = grads.get(edge.targetDomain);
      if (!uVec || !vVec || !uGrad || !vGrad) continue;
      const weight = Math.max(0, edge.weight ?? 1);
      const res = computeEdgeResidual(edge, uVec, vVec);
      if (normSq(res) <= ALIGNED_EPS) continue;

      const gu = matTransposeVec(edge.sourceMap, res, uVec.length);
      const gv = matTransposeVec(edge.targetMap, res, vVec.length);
      const vSign = (edge.mode ?? 'equality') === 'upper_bound' ? 1 : -1;
      for (let i = 0; i < uGrad.length; i++) {
        uGrad[i] = (uGrad[i] ?? 0) + 2 * weight * (gu[i] ?? 0);
      }
      for (let i = 0; i < vGrad.length; i++) {
        vGrad[i] = (vGrad[i] ?? 0) + 2 * weight * vSign * (gv[i] ?? 0);
      }
    }

    for (const s of stalks) {
      const cur = working.get(s.domain);
      const g = grads.get(s.domain);
      if (!cur || !g) continue;
      for (let i = 0; i < cur.length; i++) {
        const flex = Math.max(0, Math.min(1, s.flexibility?.[i] ?? 1));
        const stepDelta = Math.max(-2, Math.min(2, eta * flex * (g[i] ?? 0)));
        cur[i] = (cur[i] ?? 0) - stepDelta;
      }
    }
  }

  const suggestedRebalance: SheafRebalanceDelta[] = stalks
    .map((s) => {
      const proj = working.get(s.domain) ?? [...s.state];
      const delta = proj.map((val, i) => Number((val - (s.state[i] ?? 0)).toFixed(4)));
      return {
        domain: s.domain,
        delta,
        projectedState: proj.map((val) => Number(val.toFixed(4))),
      };
    })
    .filter((entry) => entry.delta.some((d) => Math.abs(d) > 1e-3));

  return {
    totalEnergy: Number(totalEnergy.toFixed(6)),
    coherent: totalEnergy <= ALIGNED_EPS,
    obstructions,
    suggestedRebalance,
    summary: buildHumanSummary(totalEnergy, obstructions),
  };
}
