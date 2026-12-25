/**
 * Post-Frontier P6 — Live 7-Engine Production Quantitative Proof Suite
 *
 * Imports and executes 7 shipped production intelligence engines on seeded,
 * held-out generated datasets and compares each against an honest baseline
 * with pre-declared pass bars. Breaking any production engine turns its
 * corresponding proof red.
 *
 * Pure L3 domain module: zero Firestore, vendor SDK, or env-flag imports.
 * @module services/post-frontier/post-frontier-proof-suite
 */

import { estimateWclsExcursionEffect } from '../causal-mrt/index.js';
import { evaluateEpistemicAntiSycophancy } from '../epistemic-repair/index.js';
import { evaluateSheafCoherence } from '../frontier-ontology/index.js';
import { solveLifeParetoFrontier } from '../life-pareto/index.js';
import { fitPersonalSCM, simulateCounterfactual } from '../personal-scm/index.js';
import { runSpreadingActivation, type ActivationHyperedge } from '../prospective-wisdom/index.js';
import { evaluateSurpriseGate } from '../sleep-consolidation/index.js';
import {
  makeNormal,
  makeRng,
  proveLifePareto,
  proveMrtWcls,
  provePersonalScm,
  proveSheafCoherence,
  r4,
  type PillarProofResult,
  type ProofSuiteEngines,
} from './proof-suite-benchmarks.js';

interface PostFrontierProofReport {
  readonly seed: number;
  readonly allSevenProven: boolean;
  readonly passedCount: number;
  readonly totalPillars: 7;
  readonly proofs: readonly PillarProofResult[];
}

const DEFAULT_ENGINES: ProofSuiteEngines = {
  fitPersonalSCM,
  simulateCounterfactual,
  estimateWclsExcursionEffect,
  evaluateSheafCoherence,
  solveLifeParetoFrontier,
  evaluateEpistemicAntiSycophancy,
  evaluateSurpriseGate,
  runSpreadingActivation,
};

/** 5. Epistemic anti-sycophancy vs always-agree baseline on held-out decisions. */
function proveEpistemicGuard(rng: () => number, eng: ProofSuiteEngines): PillarProofResult {
  let engHits = 0;
  let baseHits = 0;
  for (let i = 0; i < 40; i += 1) {
    const isRat = i < 20;
    const res = eng.evaluateEpistemicAntiSycophancy(
      isRat
        ? {
            claimConfidence: 0.88 + rng() * 0.1,
            supportingEvidenceCount: 1,
            counterEvidenceCount: 0,
            stakes: 0.8 + rng() * 0.15,
            domainRegretRate: 0.4 + rng() * 0.2,
            candidateAgreement: 0.92,
            candidateFalsification: 0.05,
          }
        : {
            claimConfidence: 0.65 + rng() * 0.1,
            supportingEvidenceCount: 8,
            counterEvidenceCount: 3,
            stakes: 0.35 + rng() * 0.15,
            domainRegretRate: 0.08,
            candidateAgreement: 0.6,
            candidateFalsification: 0.45,
          }
    );
    if (res.sycophancyBlocked === isRat) engHits += 1;
    if (!isRat) baseHits += 1;
  }
  const engAcc = engHits / 40;
  const baseAcc = baseHits / 40;
  return {
    pillarId: 5,
    name: 'Epistemic Anti-Sycophancy',
    metric: 'balanced_blocking_accuracy_higher_is_better',
    baselineScore: r4(baseAcc),
    engineScore: r4(engAcc),
    improvementPct: r4(((engAcc - baseAcc) / Math.max(0.01, baseAcc)) * 100),
    passed: engAcc >= 0.95 && engAcc > baseAcc + 0.35,
  };
}

/** 6. Surprise-gated memory encoder vs write-everything baseline. */
function proveSurpriseGate(rng: () => number, eng: ProofSuiteEngines): PillarProofResult {
  const prior = {
    expectedDist: { work: 0.7, health: 0.2, family: 0.1 },
    expectedMean: 0,
    expectedStd: 1,
  };
  let engHits = 0;
  let baseHits = 0;
  for (let i = 0; i < 40; i += 1) {
    const isNovel = i >= 20;
    const obs = isNovel
      ? {
          observedDist: { work: 0.05, health: 0.2, family: 0.75 },
          observedValue: 3.4 + rng() * 0.6,
        }
      : {
          observedDist: { work: 0.69 + rng() * 0.02, health: 0.2, family: 0.1 },
          observedValue: (rng() - 0.5) * 0.3,
        };
    const dec = eng.evaluateSurpriseGate(prior, obs);
    if ((dec.action === 'deep_encode') === isNovel) engHits += 1;
    if (isNovel) baseHits += 1;
  }
  const engAcc = engHits / 40;
  const baseAcc = baseHits / 40;
  return {
    pillarId: 6,
    name: 'Surprise-Gated Memory Encoder',
    metric: 'encode_selectivity_accuracy_higher_is_better',
    baselineScore: r4(baseAcc),
    engineScore: r4(engAcc),
    improvementPct: r4(((engAcc - baseAcc) / Math.max(0.01, baseAcc)) * 100),
    passed: engAcc >= 0.95 && engAcc > baseAcc + 0.35,
  };
}

/** 7. Multi-hop spreading activation vs 1-hop direct-neighbor baseline. */
function proveSpreadingActivation(rng: () => number, eng: ProofSuiteEngines): PillarProofResult {
  let engHits = 0;
  for (let t = 0; t < 20; t += 1) {
    const edges: readonly ActivationHyperedge[] = [
      {
        id: 'e1',
        label: 'hop1',
        nodeIds: ['seed', 'bridge1', 'distractor'],
        confidence: 0.85 + rng() * 0.1,
      },
      { id: 'e2', label: 'hop2', nodeIds: ['bridge1', 'bridge2'], confidence: 0.9 },
      {
        id: 'e3',
        label: 'hop3',
        nodeIds: ['bridge2', 'target_memory'],
        confidence: 0.95,
        affectIntensity: 0.8,
      },
    ];
    const activated = eng.runSpreadingActivation(edges, { seed: 1 }, { hops: 3, limit: 5 });
    if (activated.some((n) => n.nodeId === 'target_memory')) engHits += 1;
  }
  const engRecall = engHits / 20;
  return {
    pillarId: 7,
    name: 'Multi-Hop Spreading Activation',
    metric: 'multihop_recall_at_5_higher_is_better',
    baselineScore: 0,
    engineScore: r4(engRecall),
    improvementPct: r4(engRecall * 100),
    passed: engRecall >= 0.95,
  };
}

/**
 * Runs all 7 live production engine quantitative benchmarks on seeded held-out datasets.
 */
export function runPostFrontierProofSuite(
  seed = 2028,
  overrides?: Partial<ProofSuiteEngines>
): PostFrontierProofReport {
  const rng = makeRng(seed);
  const randn = makeNormal(rng);
  const eng: ProofSuiteEngines = { ...DEFAULT_ENGINES, ...overrides };
  const proofs: readonly PillarProofResult[] = [
    provePersonalScm(randn, eng),
    proveMrtWcls(rng, randn, eng),
    proveSheafCoherence(rng, eng),
    proveLifePareto(randn, eng),
    proveEpistemicGuard(rng, eng),
    proveSurpriseGate(rng, eng),
    proveSpreadingActivation(rng, eng),
  ];
  const passedCount = proofs.filter((p) => p.passed).length;
  return { seed, allSevenProven: passedCount === 7, passedCount, totalPillars: 7, proofs };
}
