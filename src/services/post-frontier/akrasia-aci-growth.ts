/**
 * Post-Frontier P5 (Part B) — Online Akrasia k_i Estimator, Conformalized
 * Personal SCM Wrapper (3-Day Reversible Experiment Fallback) & Longitudinal
 * Human-Growth Proof Tracker
 *
 * Pure L3 domain module composing `personal-scm` barrel.
 * Zero Firestore, vendor SDK, or env-flag imports.
 * @module services/post-frontier/akrasia-aci-growth
 */

import {
  fitPersonalSCM,
  simulateCounterfactual,
  type CausalGraphSpec,
  type DailyObservation,
} from '../personal-scm/index.js';

export interface ObservedTemporalChoice {
  readonly domain: string;
  readonly hourOfDay: number;
  readonly immediateReward: number;
  readonly delayedReward: number;
  readonly delayHours: number;
  readonly choseImmediate: boolean;
}

interface DomainAkrasiaEstimate {
  readonly domain: string;
  readonly estimatedK: number;
  readonly sampleCount: number;
  readonly impulsiveRate: number;
  readonly akrasiaWindowHours: readonly number[];
}

interface AkrasiaProfileResult {
  readonly domains: readonly DomainAkrasiaEstimate[];
  readonly highestRiskDomain: string | null;
  readonly peakAkrasiaHours: readonly number[];
}

export interface ConformalScmInput {
  readonly graph: CausalGraphSpec;
  readonly observations: readonly DailyObservation[];
  readonly observedDay: Readonly<Record<string, number>>;
  readonly interventions: Readonly<Record<string, number>>;
  readonly targetVariable: string;
  readonly historicalTargetResiduals: readonly number[];
  readonly targetAlpha?: number;
}

interface ConformalScmResult {
  readonly targetVariable: string;
  readonly baselineValue: number;
  readonly counterfactualPoint: number;
  readonly conformalLower: number;
  readonly conformalUpper: number;
  readonly halfWidth: number;
  readonly adaptedAlpha: number;
  readonly regimeShiftDetected: boolean;
  readonly recommendationMode: 'strong_recommendation' | 'reversible_3day_experiment';
  readonly experimentProtocol: string;
}

export interface HumanGrowthCheckpoint {
  readonly periodLabel: string;
  readonly brierScore: number;
  readonly emotionalRecoveryHours: number;
  readonly delegationRate: number;
  readonly conflictRepairHours: number;
  readonly scaffoldingLevel: number;
}

interface HumanGrowthReport {
  readonly checkpointCount: number;
  readonly brierImprovement: number;
  readonly recoveryLatencyReductionPct: number;
  readonly delegationGain: number;
  readonly conflictRepairReductionPct: number;
  readonly scaffoldingFadeDelta: number;
  readonly autonomousGrowthProven: boolean;
  readonly summary: string;
}

const round4 = (v: number): number => Number(v.toFixed(4));
const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));

const K_GRID = [0.002, 0.005, 0.01, 0.02, 0.04, 0.07, 0.12, 0.2, 0.35, 0.5];

/**
 * Estimates domain-specific hyperbolic discount rate k_i via maximum likelihood
 * over observed choices and identifies time-of-day akrasia vulnerability windows.
 */
export function estimateAkrasiaProfile(
  choices: readonly ObservedTemporalChoice[]
): AkrasiaProfileResult {
  const byDomain = new Map<string, ObservedTemporalChoice[]>();
  const hourCounts = new Map<number, { total: number; impulsive: number }>();

  for (const c of choices) {
    const dom = c.domain.trim().slice(0, 48) || 'general';
    const arr = byDomain.get(dom) ?? [];
    arr.push(c);
    byDomain.set(dom, arr);

    const h = clamp(Math.floor(c.hourOfDay), 0, 23);
    const hc = hourCounts.get(h) ?? { total: 0, impulsive: 0 };
    hc.total += 1;
    if (c.choseImmediate) hc.impulsive += 1;
    hourCounts.set(h, hc);
  }

  const domains: DomainAkrasiaEstimate[] = [];
  for (const [domain, list] of byDomain.entries()) {
    let bestK = 0.02;
    let bestLl = -Infinity;
    for (const k of K_GRID) {
      let ll = 0;
      for (const c of list) {
        const delayedVal = c.delayedReward / (1 + k * Math.max(0.1, c.delayHours));
        const logit = clamp(1.5 * (c.immediateReward - delayedVal), -12, 12);
        const pImm = 1 / (1 + Math.exp(-logit));
        ll += Math.log(Math.max(1e-9, c.choseImmediate ? pImm : 1 - pImm));
      }
      if (ll > bestLl) {
        bestLl = ll;
        bestK = k;
      }
    }

    const domHours = new Map<number, { t: number; imp: number }>();
    let impCount = 0;
    for (const c of list) {
      if (c.choseImmediate) impCount += 1;
      const h = clamp(Math.floor(c.hourOfDay), 0, 23);
      const entry = domHours.get(h) ?? { t: 0, imp: 0 };
      entry.t += 1;
      if (c.choseImmediate) entry.imp += 1;
      domHours.set(h, entry);
    }
    const akrasiaWindowHours = [...domHours.entries()]
      .filter(([, v]) => v.imp / v.t >= 0.6)
      .map(([h]) => h)
      .sort((a, b) => a - b);

    domains.push({
      domain,
      estimatedK: bestK,
      sampleCount: list.length,
      impulsiveRate: round4(impCount / list.length),
      akrasiaWindowHours,
    });
  }

  domains.sort((a, b) => b.estimatedK - a.estimatedK);
  const peakAkrasiaHours = [...hourCounts.entries()]
    .filter(([, v]) => v.impulsive / v.total >= 0.6)
    .map(([h]) => h)
    .sort((a, b) => a - b);

  return {
    domains,
    highestRiskDomain: domains[0]?.domain ?? null,
    peakAkrasiaHours,
  };
}

function conformalQuantile(absRes: readonly number[], alpha: number): number {
  if (absRes.length === 0) return 0;
  const sorted = [...absRes].sort((a, b) => a - b);
  const idx = clamp(Math.ceil((1 - alpha) * (sorted.length + 1)) - 1, 0, sorted.length - 1);
  return sorted[idx] ?? sorted[sorted.length - 1] ?? 0;
}

/**
 * Wraps the canonical Personal SCM (`fitPersonalSCM` + `simulateCounterfactual`)
 * in Adaptive Conformal Inference, automatically shifting from strong
 * recommendations to small reversible 3-day experiments during regime shifts.
 */
export function evaluateConformalScmIntervention(input: ConformalScmInput): ConformalScmResult {
  const scm = fitPersonalSCM(input.graph, [...input.observations]);
  const cf = simulateCounterfactual(scm, { ...input.observedDay }, { ...input.interventions });
  const target = input.targetVariable;
  const baselineValue = round4(input.observedDay[target] ?? 0);
  const counterfactualPoint = round4(cf.counterfactual[target] ?? baselineValue);

  const targetAlpha = clamp(input.targetAlpha ?? 0.1, 0.02, 0.4);
  const absRes = input.historicalTargetResiduals.map((r) => Math.abs(r));
  let alphaT = targetAlpha;
  const errs: number[] = [];
  for (let t = 4; t < absRes.length; t += 1) {
    const q = conformalQuantile(absRes.slice(Math.max(0, t - 20), t), alphaT);
    const err = (absRes[t] ?? 0) > q ? 1 : 0;
    errs.push(err);
    alphaT = clamp(alphaT + 0.06 * (targetAlpha - err), 0.01, 0.5);
  }
  const halfWidth = round4(conformalQuantile(absRes.slice(-20), alphaT));
  const recent = errs.slice(-Math.min(5, errs.length));
  const recentErr = recent.length > 0 ? recent.reduce((a, b) => a + b, 0) / recent.length : 0;
  const regimeShiftDetected = alphaT < targetAlpha * 0.7 || recentErr > targetAlpha + 0.2;

  const recommendationMode = regimeShiftDetected
    ? 'reversible_3day_experiment'
    : 'strong_recommendation';
  const experimentProtocol = regimeShiftDetected
    ? `Life regime shift detected (conformal band ±${halfWidth}); run a reversible 3-day micro-experiment on ${target} and recalibrate.`
    : `Well-calibrated regime (±${halfWidth}); counterfactual lift on ${target} is reliable for a direct move.`;

  return {
    targetVariable: target,
    baselineValue,
    counterfactualPoint,
    conformalLower: round4(counterfactualPoint - halfWidth),
    conformalUpper: round4(counterfactualPoint + halfWidth),
    halfWidth,
    adaptedAlpha: round4(alphaT),
    regimeShiftDetected,
    recommendationMode,
    experimentProtocol,
  };
}

/**
 * Verifies Pillar 7 (intelligence amplification over dependency): proves that
 * human calibration, emotional recovery, delegation, and conflict repair
 * improve longitudinally even as Ferni's scaffolding deliberately fades.
 */
export function evaluateHumanGrowthTrajectory(
  checkpoints: readonly HumanGrowthCheckpoint[]
): HumanGrowthReport {
  if (checkpoints.length < 2) {
    return {
      checkpointCount: checkpoints.length,
      brierImprovement: 0,
      recoveryLatencyReductionPct: 0,
      delegationGain: 0,
      conflictRepairReductionPct: 0,
      scaffoldingFadeDelta: 0,
      autonomousGrowthProven: false,
      summary: 'Need at least 2 longitudinal checkpoints to measure autonomous human growth.',
    };
  }
  const first = checkpoints[0];
  const last = checkpoints[checkpoints.length - 1];
  if (!first || !last) {
    return {
      checkpointCount: 0,
      brierImprovement: 0,
      recoveryLatencyReductionPct: 0,
      delegationGain: 0,
      conflictRepairReductionPct: 0,
      scaffoldingFadeDelta: 0,
      autonomousGrowthProven: false,
      summary: 'No checkpoints supplied.',
    };
  }

  const brierImprovement = round4(first.brierScore - last.brierScore);
  const recoveryLatencyReductionPct = round4(
    first.emotionalRecoveryHours > 0
      ? ((first.emotionalRecoveryHours - last.emotionalRecoveryHours) /
          first.emotionalRecoveryHours) *
          100
      : 0
  );
  const delegationGain = round4(last.delegationRate - first.delegationRate);
  const conflictRepairReductionPct = round4(
    first.conflictRepairHours > 0
      ? ((first.conflictRepairHours - last.conflictRepairHours) / first.conflictRepairHours) * 100
      : 0
  );
  const scaffoldingFadeDelta = round4(first.scaffoldingLevel - last.scaffoldingLevel);

  const autonomousGrowthProven =
    brierImprovement > 0 &&
    recoveryLatencyReductionPct > 0 &&
    delegationGain > 0 &&
    conflictRepairReductionPct > 0 &&
    scaffoldingFadeDelta > 0;

  return {
    checkpointCount: checkpoints.length,
    brierImprovement,
    recoveryLatencyReductionPct,
    delegationGain,
    conflictRepairReductionPct,
    scaffoldingFadeDelta,
    autonomousGrowthProven,
    summary: autonomousGrowthProven
      ? `Autonomous human intelligence amplification verified: Brier improved by ${brierImprovement}, recovery latency cut ${recoveryLatencyReductionPct}%, conflict repair cut ${conflictRepairReductionPct}%, while AI scaffolding faded by ${scaffoldingFadeDelta}.`
      : 'Growth trajectory still maturing; continue ZPD fading checkpoints.',
  };
}
