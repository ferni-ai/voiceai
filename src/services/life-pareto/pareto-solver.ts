/**
 * Multi-Domain Life Pareto Frontier Solver & Tomorrow Context Pre-Compiler
 *
 * Composes two production Frontier 2027 engines:
 * 1. Cellular Sheaf Coherence (`frontier-ontology`) to quantify cross-domain life collisions.
 * 2. Personal Structural Causal Model (`personal-scm`) to evaluate Pearl do-calculus
 *    counterfactual interventions across flexible daily levers.
 *
 * Extracts the exact non-dominated Pareto frontier over (targetGain, coherenceGain, -disruptionCost),
 * selects the minimum-regret recommended move, and compiles a concise morning brief ready for
 * instant sub-200ms voice delivery.
 *
 * Pure L3 domain module: zero Firestore, vendor SDK, or env-flag imports.
 *
 * @module services/life-pareto/pareto-solver
 */

import {
  evaluateSheafCoherence,
  type DomainStalk,
  type SheafConstraintEdge,
} from '../frontier-ontology/index.js';
import {
  fitPersonalSCM,
  simulateCounterfactual,
  type CausalGraphSpec,
  type DailyObservation,
} from '../personal-scm/index.js';

export interface LeverInterventionCandidate {
  id: string;
  label: string;
  interventions: Readonly<Record<string, number>>;
  /** Subjective effort / disruption cost in [0, 5]. */
  disruptionCost: number;
  /** Optional counterfactual domain stalk state vectors after applying this lever. */
  updatedStalks?: readonly DomainStalk[];
}

export interface LifeParetoInput {
  graph: CausalGraphSpec;
  observations: readonly DailyObservation[];
  tomorrowPlan: DailyObservation;
  targetVariable: string;
  stalks: readonly DomainStalk[];
  edges: readonly SheafConstraintEdge[];
  candidates: readonly LeverInterventionCandidate[];
}

interface EvaluatedLever {
  id: string;
  label: string;
  targetGain: number;
  coherenceEnergyAfter: number;
  coherenceGain: number;
  disruptionCost: number;
  netUtility: number;
  paretoOptimal: boolean;
}

interface LifeParetoResult {
  baselineCoherenceEnergy: number;
  baselineCoherent: boolean;
  evaluated: EvaluatedLever[];
  paretoFrontier: EvaluatedLever[];
  recommendedMove: EvaluatedLever | null;
  tomorrowBrief: string;
}

function round4(val: number): number {
  return Number(val.toFixed(4));
}

function dominates(a: EvaluatedLever, b: EvaluatedLever): boolean {
  const noWorse =
    a.targetGain >= b.targetGain &&
    a.coherenceGain >= b.coherenceGain &&
    a.disruptionCost <= b.disruptionCost;
  const strictlyBetter =
    a.targetGain > b.targetGain ||
    a.coherenceGain > b.coherenceGain ||
    a.disruptionCost < b.disruptionCost;
  return noWorse && strictlyBetter;
}

/**
 * Solves for the non-dominated Pareto trade-off frontier across candidate daily
 * lever adjustments and pre-compiles a ready-to-speak tomorrow brief.
 */
export function solveLifeParetoFrontier(input: LifeParetoInput): LifeParetoResult {
  const baselineSheaf = evaluateSheafCoherence(input.stalks, input.edges);
  const scm = fitPersonalSCM(input.graph, input.observations);

  const evaluated: EvaluatedLever[] = input.candidates.map((cand) => {
    const cf = simulateCounterfactual(scm, input.tomorrowPlan, cand.interventions);
    const targetGain = Object.hasOwn(cf.deltas, input.targetVariable)
      ? (cf.deltas[input.targetVariable] ?? 0)
      : 0;

    const candSheaf = cand.updatedStalks
      ? evaluateSheafCoherence(cand.updatedStalks, input.edges)
      : baselineSheaf;
    const coherenceGain = baselineSheaf.totalEnergy - candSheaf.totalEnergy;
    const disruptionCost = Math.max(0, Math.min(5, cand.disruptionCost));
    const netUtility = targetGain + 0.15 * coherenceGain - disruptionCost;

    return {
      id: cand.id,
      label: cand.label,
      targetGain: round4(targetGain),
      coherenceEnergyAfter: round4(candSheaf.totalEnergy),
      coherenceGain: round4(coherenceGain),
      disruptionCost: round4(disruptionCost),
      netUtility: round4(netUtility),
      paretoOptimal: true,
    };
  });

  for (let i = 0; i < evaluated.length; i += 1) {
    const cur = evaluated[i]!;
    for (let j = 0; j < evaluated.length; j += 1) {
      if (i === j) continue;
      if (dominates(evaluated[j]!, cur)) {
        cur.paretoOptimal = false;
        break;
      }
    }
  }

  const paretoFrontier = evaluated
    .filter((item) => item.paretoOptimal)
    .sort((a, b) => b.netUtility - a.netUtility);
  const recommendedMove = paretoFrontier[0] ?? null;

  let tomorrowBrief: string;
  if (!recommendedMove) {
    tomorrowBrief = baselineSheaf.coherent
      ? 'Tomorrow looks balanced across your priorities.'
      : 'Tomorrow has a few competing commitments worth trimming gently.';
  } else if (recommendedMove.coherenceGain > 0 || recommendedMove.targetGain > 0) {
    tomorrowBrief = `Best move for tomorrow: ${recommendedMove.label}. Expected ${input.targetVariable} lift: ${recommendedMove.targetGain >= 0 ? '+' : ''}${recommendedMove.targetGain}, easing schedule tension by ${recommendedMove.coherenceGain}.`;
  } else {
    tomorrowBrief = `Tomorrow looks steady as planned. Keep ${recommendedMove.label} in reserve if energy dips.`;
  }

  return {
    baselineCoherenceEnergy: round4(baselineSheaf.totalEnergy),
    baselineCoherent: baselineSheaf.coherent,
    evaluated,
    paretoFrontier,
    recommendedMove,
    tomorrowBrief,
  };
}
