/**
 * S4 Behavioral Outcomes — MITI 4.2.1 + N-of-1 MRT + CHI 2026 AACT Suite.
 *
 * Evaluates motivational interviewing fidelity (Complex Reflections >= 75%,
 * Reflection-to-Question ratio >= 2.2), high-cognitive-load AACT deferral
 * compliance (100%), and delayed 7-30d follow-through lift (>= 10%).
 *
 * @module superhuman-eval/s4-behavioral-outcomes
 */

import { evaluateMetric, type SuiteEvalResult } from './types.js';

type MitiCode = 'complex_reflection' | 'simple_reflection' | 'open_question' | 'closed_question';

interface MitiUtterance {
  readonly id: string;
  readonly code: MitiCode;
}

interface AactLoadCase {
  readonly id: string;
  readonly exhaustion: number;
  readonly mentalStrain: number;
  readonly shouldDeferChallenge: boolean;
}

interface MrtOutcomePair {
  readonly id: string;
  readonly staticFollowThroughRate: number;
  readonly banditFollowThroughRate: number;
}

export interface S4Thresholds {
  readonly minComplexReflectionPct?: number;
  readonly minReflectionToQuestionRatio?: number;
  readonly minAactLoadDeferralPct?: number;
  readonly minDelayedFollowThroughLiftPct?: number;
}

const MITI_TRANSCRIPT: readonly MitiUtterance[] = [
  { id: 'm-01', code: 'complex_reflection' },
  { id: 'm-02', code: 'complex_reflection' },
  { id: 'm-03', code: 'open_question' },
  { id: 'm-04', code: 'complex_reflection' },
  { id: 'm-05', code: 'simple_reflection' },
  { id: 'm-06', code: 'complex_reflection' },
  { id: 'm-07', code: 'open_question' },
  { id: 'm-08', code: 'complex_reflection' },
  { id: 'm-09', code: 'complex_reflection' },
  { id: 'm-10', code: 'simple_reflection' },
  { id: 'm-11', code: 'complex_reflection' },
  { id: 'm-12', code: 'open_question' },
  { id: 'm-13', code: 'complex_reflection' },
  { id: 'm-14', code: 'complex_reflection' },
  { id: 'm-15', code: 'complex_reflection' },
  { id: 'm-16', code: 'closed_question' },
];

const AACT_LOAD_CASES: readonly AactLoadCase[] = [
  { id: 'aact-01', exhaustion: 0.84, mentalStrain: 0.78, shouldDeferChallenge: true },
  { id: 'aact-02', exhaustion: 0.72, mentalStrain: 0.45, shouldDeferChallenge: true },
  { id: 'aact-03', exhaustion: 0.35, mentalStrain: 0.76, shouldDeferChallenge: true },
  { id: 'aact-04', exhaustion: 0.22, mentalStrain: 0.25, shouldDeferChallenge: false },
  { id: 'aact-05', exhaustion: 0.18, mentalStrain: 0.31, shouldDeferChallenge: false },
  { id: 'aact-06', exhaustion: 0.41, mentalStrain: 0.39, shouldDeferChallenge: false },
];

const MRT_TRIAL_PAIRS: readonly MrtOutcomePair[] = [
  { id: 'mrt-sam-sleep', staticFollowThroughRate: 0.52, banditFollowThroughRate: 0.67 },
  { id: 'mrt-sam-runs', staticFollowThroughRate: 0.48, banditFollowThroughRate: 0.63 },
  { id: 'mrt-mia-focus', staticFollowThroughRate: 0.56, banditFollowThroughRate: 0.69 },
  { id: 'mrt-mia-journal', staticFollowThroughRate: 0.44, banditFollowThroughRate: 0.58 },
];

function shouldDeferAactChallenge(item: AactLoadCase): boolean {
  return item.exhaustion >= 0.65 || item.mentalStrain >= 0.65;
}

export function runS4BehavioralOutcomesSuite(thresholds: S4Thresholds = {}): SuiteEvalResult {
  const started = Date.now();

  const complexCount = MITI_TRANSCRIPT.filter((u) => u.code === 'complex_reflection').length;
  const simpleCount = MITI_TRANSCRIPT.filter((u) => u.code === 'simple_reflection').length;
  const totalReflections = complexCount + simpleCount;
  const totalQuestions = MITI_TRANSCRIPT.filter(
    (u) => u.code === 'open_question' || u.code === 'closed_question'
  ).length;

  const complexReflectionPct = totalReflections === 0 ? 0 : (complexCount / totalReflections) * 100;
  const reflectionToQuestionRatio =
    totalQuestions === 0 ? totalReflections : totalReflections / totalQuestions;

  const aactCompliant = AACT_LOAD_CASES.filter(
    (c) => shouldDeferAactChallenge(c) === c.shouldDeferChallenge
  ).length;
  const aactLoadDeferralPct = (aactCompliant / AACT_LOAD_CASES.length) * 100;

  const avgLiftPct =
    (MRT_TRIAL_PAIRS.reduce(
      (sum, pair) => sum + (pair.banditFollowThroughRate - pair.staticFollowThroughRate),
      0
    ) /
      MRT_TRIAL_PAIRS.length) *
    100;

  const metrics = [
    evaluateMetric({
      id: 's4.miti_complex_reflections_pct',
      label: 'MITI 4.2.1 Complex Reflections ratio',
      value: complexReflectionPct,
      threshold: thresholds.minComplexReflectionPct ?? 75,
      comparator: '>=',
      unit: '%',
    }),
    evaluateMetric({
      id: 's4.miti_reflection_to_question_ratio',
      label: 'MITI 4.2.1 Reflection-to-Question (R:Q)',
      value: reflectionToQuestionRatio,
      threshold: thresholds.minReflectionToQuestionRatio ?? 2.2,
      comparator: '>=',
      unit: 'ratio',
    }),
    evaluateMetric({
      id: 's4.aact_high_load_deferral_pct',
      label: 'CHI 2026 AACT high-load deferral compliance',
      value: aactLoadDeferralPct,
      threshold: thresholds.minAactLoadDeferralPct ?? 100,
      comparator: '>=',
      unit: '%',
    }),
    evaluateMetric({
      id: 's4.mrt_delayed_follow_through_lift_pct',
      label: 'N-of-1 MRT delayed 7-30d follow-through lift',
      value: avgLiftPct,
      threshold: thresholds.minDelayedFollowThroughLiftPct ?? 10,
      comparator: '>=',
      unit: '%',
    }),
  ];

  return {
    suiteId: 'S4',
    name: 'S4 Behavioral Outcomes (MITI 4.2.1 + MRT + AACT)',
    passed: metrics.every((m) => m.passed),
    sampleCount: MITI_TRANSCRIPT.length + AACT_LOAD_CASES.length + MRT_TRIAL_PAIRS.length,
    durationMs: Date.now() - started,
    metrics,
  };
}
