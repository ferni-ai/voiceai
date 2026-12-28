/**
 * Personal Structural Causal Model (SCM) & Pearl do-Calculus Counterfactual Simulator.
 *
 * Fits per-person linear structural equations over an acyclic causal graph from
 * longitudinal daily observations (sleep, meetings, workouts, late screens, stress,
 * energy, focus, mood) using closed-form Ridge regression, then performs exact
 * three-step counterfactual inference:
 *   1. Abduction  — recover day-specific exogenous residuals U = X - f(Pa(X))
 *   2. Action     — clamp intervened variables do(X_i = x*)
 *   3. Prediction — propagate forward in topological order with U preserved
 *
 * Pure L3 domain module: zero Firestore, vendor SDK, or env-flag imports.
 *
 * @module services/personal-scm/scm-engine
 */

export interface CausalGraphSpec {
  /** Topologically ordered variable names (parents must appear before children). */
  readonly variables: readonly string[];
  /** Parent variable names for each endogenous variable. */
  readonly parents: Readonly<Record<string, readonly string[]>>;
}

export type DailyObservation = Readonly<Record<string, number>>;

interface StructuralEquation {
  readonly variable: string;
  readonly parents: readonly string[];
  readonly intercept: number;
  readonly weights: Readonly<Record<string, number>>;
  readonly residualStd: number;
}

interface PersonalSCM {
  readonly variables: readonly string[];
  readonly equations: Readonly<Record<string, StructuralEquation>>;
  readonly sampleCount: number;
}

interface CausalDriver {
  readonly cause: string;
  readonly target: string;
  readonly totalEffectPerUnit: number;
  readonly direction: 'positive' | 'negative';
}

interface CounterfactualResult {
  readonly observed: Readonly<Record<string, number>>;
  readonly intervened: Readonly<Record<string, number>>;
  readonly counterfactual: Readonly<Record<string, number>>;
  readonly deltas: Readonly<Record<string, number>>;
}

/** Solves A * x = b via Gaussian elimination with partial pivoting. */
function solveLinearSystem(matrix: number[][], rhs: number[]): number[] {
  const n = rhs.length;
  const a = matrix.map((row) => [...row]);
  const b = [...rhs];

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxAbs = Math.abs(a[col]?.[col] ?? 0);
    for (let r = col + 1; r < n; r++) {
      const val = Math.abs(a[r]?.[col] ?? 0);
      if (val > maxAbs) {
        maxAbs = val;
        pivotRow = r;
      }
    }
    if (maxAbs < 1e-12) continue;
    if (pivotRow !== col) {
      const tmpRow = a[col]!;
      a[col] = a[pivotRow]!;
      a[pivotRow] = tmpRow;
      const tmpB = b[col]!;
      b[col] = b[pivotRow]!;
      b[pivotRow] = tmpB;
    }
    const pivot = a[col]![col]!;
    for (let r = col + 1; r < n; r++) {
      const factor = (a[r]![col] ?? 0) / pivot;
      if (factor === 0) continue;
      for (let c = col; c < n; c++) {
        a[r]![c] = (a[r]![c] ?? 0) - factor * (a[col]![c] ?? 0);
      }
      b[r] = (b[r] ?? 0) - factor * (b[col] ?? 0);
    }
  }

  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    const diag = a[r]?.[r] ?? 0;
    if (Math.abs(diag) < 1e-12) continue;
    let sum = b[r] ?? 0;
    for (let c = r + 1; c < n; c++) {
      sum -= (a[r]![c] ?? 0) * (x[c] ?? 0);
    }
    x[r] = sum / diag;
  }
  return x;
}

function fitRidgeEquation(
  variable: string,
  parents: readonly string[],
  rows: readonly DailyObservation[],
  ridgeLambda: number
): StructuralEquation {
  const validRows = rows.filter(
    (r) =>
      typeof r[variable] === 'number' &&
      Number.isFinite(r[variable]) &&
      parents.every((p) => typeof r[p] === 'number' && Number.isFinite(r[p]))
  );
  if (validRows.length === 0) {
    return { variable, parents, intercept: 0, weights: {}, residualStd: 0 };
  }

  // Design matrix [1, parent_1, ..., parent_k]
  const dim = parents.length + 1;
  const xtx = Array.from({ length: dim }, () => new Array<number>(dim).fill(0));
  const xty = new Array<number>(dim).fill(0);

  for (const row of validRows) {
    const feat = [1, ...parents.map((p) => row[p] ?? 0)];
    const y = row[variable] ?? 0;
    for (let i = 0; i < dim; i++) {
      xty[i] = (xty[i] ?? 0) + (feat[i] ?? 0) * y;
      for (let j = 0; j < dim; j++) {
        xtx[i]![j] = (xtx[i]![j] ?? 0) + (feat[i] ?? 0) * (feat[j] ?? 0);
      }
    }
  }

  // Penalize slopes only (never intercept).
  for (let i = 1; i < dim; i++) {
    xtx[i]![i] = (xtx[i]![i] ?? 0) + ridgeLambda;
  }

  const coefs = solveLinearSystem(xtx, xty);
  const intercept = coefs[0] ?? 0;
  const weights: Record<string, number> = {};
  parents.forEach((p, idx) => {
    weights[p] = Number((coefs[idx + 1] ?? 0).toFixed(6));
  });

  let sqErr = 0;
  for (const row of validRows) {
    let pred = intercept;
    for (const p of parents) pred += (weights[p] ?? 0) * (row[p] ?? 0);
    const err = (row[variable] ?? 0) - pred;
    sqErr += err * err;
  }
  const residualStd = Math.sqrt(sqErr / Math.max(1, validRows.length));

  return {
    variable,
    parents,
    intercept: Number(intercept.toFixed(6)),
    weights,
    residualStd: Number(residualStd.toFixed(6)),
  };
}

/**
 * Fits a per-person Structural Causal Model over a topologically ordered DAG.
 * Any parent edge that would violate topological order is ignored to guarantee acyclicity.
 */
export function fitPersonalSCM(
  spec: CausalGraphSpec,
  observations: readonly DailyObservation[],
  ridgeLambda = 0.25
): PersonalSCM {
  const indexOf = new Map<string, number>();
  spec.variables.forEach((v, i) => indexOf.set(v, i));

  const equations: Record<string, StructuralEquation> = {};
  const lam = Math.max(1e-4, Math.min(100, ridgeLambda));

  for (const v of spec.variables) {
    const vIdx = indexOf.get(v) ?? 0;
    const rawParents = Object.hasOwn(spec.parents, v) ? (spec.parents[v] ?? []) : [];
    const validParents = rawParents.filter((p) => {
      const pIdx = indexOf.get(p);
      return pIdx !== undefined && pIdx < vIdx;
    });
    equations[v] = fitRidgeEquation(v, validParents, observations, lam);
  }

  return {
    variables: [...spec.variables],
    equations,
    sampleCount: observations.length,
  };
}

/**
 * Executes Pearl's 3-step counterfactual algorithm (Abduction -> Action -> Prediction)
 * on an observed day given one or more `do(X = x*)` interventions.
 */
export function simulateCounterfactual(
  scm: PersonalSCM,
  observedDay: DailyObservation,
  interventions: Readonly<Record<string, number>>
): CounterfactualResult {
  // 1. Abduction: recover exogenous residuals U_v for every variable
  const residuals: Record<string, number> = Object.create(null) as Record<string, number>;
  for (const v of scm.variables) {
    const eq = Object.hasOwn(scm.equations, v) ? scm.equations[v] : undefined;
    if (!eq) continue;
    let predicted = eq.intercept;
    for (const p of eq.parents) {
      const pObs = Object.hasOwn(observedDay, p) ? (observedDay[p] ?? 0) : 0;
      const pW = Object.hasOwn(eq.weights, p) ? (eq.weights[p] ?? 0) : 0;
      predicted += pW * pObs;
    }
    const vObs = Object.hasOwn(observedDay, v) ? observedDay[v] : undefined;
    residuals[v] = (vObs ?? predicted) - predicted;
  }

  // 2. Action + 3. Prediction: propagate in topological order
  const counterfactual: Record<string, number> = {};
  const deltas: Record<string, number> = {};

  for (const v of scm.variables) {
    const doVal = Object.hasOwn(interventions, v) ? interventions[v] : undefined;
    if (typeof doVal === 'number' && Number.isFinite(doVal)) {
      counterfactual[v] = Number(doVal.toFixed(4));
    } else {
      const eq = Object.hasOwn(scm.equations, v) ? scm.equations[v] : undefined;
      let val = (eq?.intercept ?? 0) + (residuals[v] ?? 0);
      for (const p of eq?.parents ?? []) {
        const pW = eq && Object.hasOwn(eq.weights, p) ? (eq.weights[p] ?? 0) : 0;
        const pVal = Object.hasOwn(counterfactual, p)
          ? counterfactual[p]
          : Object.hasOwn(observedDay, p)
            ? observedDay[p]
            : 0;
        val += pW * (pVal ?? 0);
      }
      counterfactual[v] = Number(val.toFixed(4));
    }
    const obsVal = Object.hasOwn(observedDay, v) ? (observedDay[v] ?? 0) : 0;
    deltas[v] = Number(((counterfactual[v] ?? obsVal) - obsVal).toFixed(4));
  }

  return {
    observed: { ...observedDay },
    intervened: { ...interventions },
    counterfactual,
    deltas,
  };
}

/**
 * Computes exact total causal effect (direct + indirect mediated paths) of every
 * ancestor variable on a target outcome by propagating a +1 unit intervention.
 */
export function identifyTopDrivers(
  scm: PersonalSCM,
  targetVariable: string,
  limit = 5
): readonly CausalDriver[] {
  if (!scm.variables.includes(targetVariable)) return [];
  const zeroDay: Record<string, number> = {};
  for (const v of scm.variables) zeroDay[v] = 0;

  const drivers: CausalDriver[] = [];
  for (const cause of scm.variables) {
    if (cause === targetVariable) continue;
    const base = simulateCounterfactual(scm, zeroDay, { [cause]: 0 });
    const plusOne = simulateCounterfactual(scm, zeroDay, { [cause]: 1 });
    const totalEffect =
      (plusOne.counterfactual[targetVariable] ?? 0) - (base.counterfactual[targetVariable] ?? 0);
    if (Math.abs(totalEffect) > 1e-4) {
      drivers.push({
        cause,
        target: targetVariable,
        totalEffectPerUnit: Number(totalEffect.toFixed(4)),
        direction: totalEffect >= 0 ? 'positive' : 'negative',
      });
    }
  }

  return drivers
    .sort((a, b) => Math.abs(b.totalEffectPerUnit) - Math.abs(a.totalEffectPerUnit))
    .slice(0, Math.max(1, Math.min(16, limit)));
}
