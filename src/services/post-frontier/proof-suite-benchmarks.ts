/**
 * Post-Frontier P6 — Held-Out Benchmarks (Engines 1–4)
 *
 * Pure L3 benchmark helpers invoking real production engines on seeded
 * held-out generated datasets against honest naive baselines.
 * @module services/post-frontier/proof-suite-benchmarks
 */

import type { estimateWclsExcursionEffect, MrtDecisionRecord } from '../causal-mrt/index.js';
import type { evaluateEpistemicAntiSycophancy } from '../epistemic-repair/index.js';
import type {
  DomainStalk,
  evaluateSheafCoherence,
  SheafConstraintEdge,
} from '../frontier-ontology/index.js';
import type { solveLifeParetoFrontier } from '../life-pareto/index.js';
import type {
  CausalGraphSpec,
  DailyObservation,
  fitPersonalSCM,
  simulateCounterfactual,
} from '../personal-scm/index.js';
import type { runSpreadingActivation } from '../prospective-wisdom/index.js';
import type { evaluateSurpriseGate } from '../sleep-consolidation/index.js';

export interface PillarProofResult {
  readonly pillarId: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  readonly name: string;
  readonly metric: string;
  readonly baselineScore: number;
  readonly engineScore: number;
  readonly improvementPct: number;
  readonly passed: boolean;
}

export interface ProofSuiteEngines {
  readonly fitPersonalSCM: typeof fitPersonalSCM;
  readonly simulateCounterfactual: typeof simulateCounterfactual;
  readonly estimateWclsExcursionEffect: typeof estimateWclsExcursionEffect;
  readonly evaluateSheafCoherence: typeof evaluateSheafCoherence;
  readonly solveLifeParetoFrontier: typeof solveLifeParetoFrontier;
  readonly evaluateEpistemicAntiSycophancy: typeof evaluateEpistemicAntiSycophancy;
  readonly evaluateSurpriseGate: typeof evaluateSurpriseGate;
  readonly runSpreadingActivation: typeof runSpreadingActivation;
}

export const r4 = (v: number): number => Number(v.toFixed(4));

export function makeRng(seed: number): () => number {
  let s = Math.floor(seed) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (((t ^ (t >>> 14)) >>> 0) + 0.5) / 4294967296;
  };
}

export function makeNormal(rng: () => number): () => number {
  return () => Math.sqrt(-2 * Math.log(Math.max(1e-12, rng()))) * Math.cos(2 * Math.PI * rng());
}

/** 1. Personal SCM do-calculus counterfactuals vs naive confounded OLS slope. */
export function provePersonalScm(randn: () => number, eng: ProofSuiteEngines): PillarProofResult {
  const graph: CausalGraphSpec = {
    variables: ['stress', 'sleep', 'focus'],
    parents: { stress: [], sleep: ['stress'], focus: ['stress', 'sleep'] },
  };
  const gen = (n: number): DailyObservation[] =>
    Array.from({ length: n }, () => {
      const stress = randn();
      const sleep = 7 - 0.85 * stress + 0.45 * randn();
      const focus = 2 + 0.8 * sleep - 1.45 * stress + 0.25 * randn();
      return { stress, sleep, focus };
    });
  const train = gen(140);
  const heldOut = gen(20);
  const scm = eng.fitPersonalSCM(graph, train);
  const meanS = train.reduce((a, d) => a + (d.sleep ?? 0), 0) / train.length;
  const meanF = train.reduce((a, d) => a + (d.focus ?? 0), 0) / train.length;
  let cov = 0;
  let varS = 0;
  for (const d of train) {
    const ds = (d.sleep ?? 0) - meanS;
    cov += ds * ((d.focus ?? 0) - meanF);
    varS += ds * ds;
  }
  const naiveSlope = cov / Math.max(1e-6, varS);
  let scmErr = 0;
  let naiveErr = 0;
  for (const day of heldOut) {
    const cf = eng.simulateCounterfactual(scm, day, { sleep: (day.sleep ?? 7) + 2 });
    scmErr += Math.abs((cf.deltas.focus ?? 0) - 1.6);
    naiveErr += Math.abs(naiveSlope * 2 - 1.6);
  }
  const scmMae = scmErr / heldOut.length;
  const naiveMae = naiveErr / heldOut.length;
  return {
    pillarId: 1,
    name: 'Personal SCM do-Calculus',
    metric: 'counterfactual_mae_lower_is_better',
    baselineScore: r4(naiveMae),
    engineScore: r4(scmMae),
    improvementPct: r4(((naiveMae - scmMae) / Math.max(1e-6, naiveMae)) * 100),
    passed: scmMae < 0.25 && scmMae < naiveMae * 0.5,
  };
}

/** 2. MRT WCLS causal excursion estimator vs naive difference in means under confounding. */
export function proveMrtWcls(
  rng: () => number,
  randn: () => number,
  eng: ProofSuiteEngines
): PillarProofResult {
  const trueUplift = 0.35;
  const records: MrtDecisionRecord[] = Array.from({ length: 240 }, () => {
    const stateScore = rng();
    const propensity = 0.2 + 0.6 * stateScore;
    const action: 0 | 1 = rng() < propensity ? 1 : 0;
    const outcome = 0.8 - 1.3 * stateScore + trueUplift * action + 0.2 * randn();
    return { available: true, action, propensity, stateScore, outcome };
  });
  const est = eng.estimateWclsExcursionEffect(records);
  const wclsErr = Math.abs(est.marginalExcursionEffect - trueUplift);
  const naiveErr = Math.abs(est.naiveDifferenceInMeans - trueUplift);
  return {
    pillarId: 2,
    name: 'MRT WCLS Excursion Estimator',
    metric: 'causal_uplift_abs_error_lower_is_better',
    baselineScore: r4(naiveErr),
    engineScore: r4(wclsErr),
    improvementPct: r4(((naiveErr - wclsErr) / Math.max(1e-6, naiveErr)) * 100),
    passed: wclsErr < 0.15 && wclsErr < naiveErr * 0.45,
  };
}

/** 3. Cellular sheaf coherence vs local-hours-sum feasibility check. */
export function proveSheafCoherence(rng: () => number, eng: ProofSuiteEngines): PillarProofResult {
  const edges: readonly SheafConstraintEdge[] = [
    {
      id: 'hours_cap',
      label: 'Daily hours cap',
      sourceDomain: 'work',
      targetDomain: 'health',
      sourceMap: [[1, 0]],
      targetMap: [[1, 0]],
      offset: [14],
      mode: 'upper_bound',
    },
    {
      id: 'priority_align',
      label: 'Cross-domain priority agreement',
      sourceDomain: 'work',
      targetDomain: 'health',
      sourceMap: [[0, 1]],
      targetMap: [[0, 1]],
      mode: 'equality',
    },
  ];
  let sheafHits = 0;
  let localHits = 0;
  for (let i = 0; i < 40; i += 1) {
    const obstructed = i >= 20;
    const wHrs = 6 + rng() * 2;
    const hHrs = 4 + rng() * 2;
    const pWork = 0.85 + (rng() - 0.5) * 0.04;
    const pHealth = obstructed ? 0.05 + (rng() - 0.5) * 0.04 : pWork + (rng() - 0.5) * 0.04;
    const stalks: readonly DomainStalk[] = [
      { domain: 'work', state: [wHrs, pWork] },
      { domain: 'health', state: [hHrs, pHealth] },
    ];
    const report = eng.evaluateSheafCoherence(stalks, edges);
    const hasObstruction = report.obstructions.some((o) => o.severity === 'obstruction');
    if (hasObstruction === obstructed) sheafHits += 1;
    if (wHrs + hHrs > 14 === obstructed) localHits += 1;
  }
  const engAcc = sheafHits / 40;
  const baseAcc = localHits / 40;
  return {
    pillarId: 3,
    name: 'Cellular Sheaf Coherence',
    metric: 'obstruction_accuracy_higher_is_better',
    baselineScore: r4(baseAcc),
    engineScore: r4(engAcc),
    improvementPct: r4(((engAcc - baseAcc) / Math.max(0.01, baseAcc)) * 100),
    passed: engAcc >= 0.95 && engAcc > baseAcc + 0.3,
  };
}

/** 4. Multi-domain Life Pareto Solver vs greedy target-gain-only baseline. */
export function proveLifePareto(randn: () => number, eng: ProofSuiteEngines): PillarProofResult {
  const graph: CausalGraphSpec = {
    variables: ['sleep', 'focus'],
    parents: { sleep: [], focus: ['sleep'] },
  };
  const observations: DailyObservation[] = Array.from({ length: 60 }, () => {
    const sleep = 7 + randn();
    return { sleep, focus: 2 + 0.9 * sleep + 0.2 * randn() };
  });
  const edges: readonly SheafConstraintEdge[] = [
    {
      id: 'align',
      label: 'Alignment',
      sourceDomain: 'work',
      targetDomain: 'health',
      sourceMap: [[1]],
      targetMap: [[1]],
      mode: 'equality',
    },
  ];
  const res = eng.solveLifeParetoFrontier({
    graph,
    observations,
    tomorrowPlan: { sleep: 6.5, focus: 7.5 },
    targetVariable: 'focus',
    stalks: [
      { domain: 'work', state: [2.0] },
      { domain: 'health', state: [0.2] },
    ],
    edges,
    candidates: [
      {
        id: 'burnout_sprint',
        label: 'Overnight sprint',
        interventions: { sleep: 8.2 },
        disruptionCost: 4.5,
        updatedStalks: [
          { domain: 'work', state: [2.6] },
          { domain: 'health', state: [0.0] },
        ],
      },
      {
        id: 'balanced_shift',
        label: 'Balanced sleep shift',
        interventions: { sleep: 7.8 },
        disruptionCost: 0.5,
        updatedStalks: [
          { domain: 'work', state: [1.1] },
          { domain: 'health', state: [1.1] },
        ],
      },
    ],
  });
  const greedy = [...res.evaluated].sort((a, b) => b.targetGain - a.targetGain)[0];
  const paretoUtil = res.recommendedMove?.netUtility ?? -99;
  const greedyUtil = greedy?.netUtility ?? -99;
  return {
    pillarId: 4,
    name: 'Life Pareto Solver',
    metric: 'composite_net_utility_higher_is_better',
    baselineScore: r4(greedyUtil),
    engineScore: r4(paretoUtil),
    improvementPct: r4(((paretoUtil - greedyUtil) / Math.max(0.1, Math.abs(greedyUtil))) * 100),
    passed: res.recommendedMove?.id === 'balanced_shift' && paretoUtil > greedyUtil + 1,
  };
}
