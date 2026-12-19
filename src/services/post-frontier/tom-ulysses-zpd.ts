/**
 * Post-Frontier P3 — Intra-Personal Ulysses Contracts, Recursive Level-k
 * Theory of Mind & Zone of Proximal Development (ZPD) Dynamic Scaffolding
 *
 * Pure L3 domain library (exposed via flag-gated HTTP routes only; no live
 * voice-loop caller is wired in this PR) composing `evaluateHumanAgency`.
 * Zero Firestore, vendor SDK, or env-flag imports.
 *
 * @module services/post-frontier/tom-ulysses-zpd
 */

import { evaluateHumanAgency, type HumanAgencySignals } from '../mccl-agency/index.js';

export interface UlyssesContractInput {
  readonly contractLabel: string;
  readonly immediateReward: number;
  readonly delayedLongTermReward: number;
  readonly delayHours: number;
  readonly calmDiscountRateK?: number;
  readonly currentFatigueStress: number;
  readonly coolingOffHours?: number;
  readonly nowIso: string;
  readonly safetyHold?: boolean;
}

interface UlyssesContractDecision {
  readonly reversalDetected: boolean;
  readonly action: 'hold_cooling_off' | 'allow' | 'suppressed';
  readonly safetySuppressed: boolean;
  readonly calmDiscountedValue: number;
  readonly presentDiscountedValue: number;
  readonly coolingOffUntilIso: string | null;
  readonly reminder: string;
}

export interface RelationshipAxisBelief {
  readonly axis: string;
  readonly selfPriority: number;
  readonly estimatedOtherPriority: number;
  readonly whatOtherThinksSelfWants: number;
}

export interface RelationshipToMInput {
  readonly otherLabel: string;
  readonly axes: readonly RelationshipAxisBelief[];
}

interface RelationshipToMAnalysis {
  readonly misunderstandingAxis: string;
  readonly maxExpectationGap: number;
  readonly paretoBridgeAxis: string;
  readonly paretoJointValue: number;
  readonly conflictRisk: 'low' | 'moderate' | 'high';
  readonly thirtySecondOpening: string;
}

export interface ZpdScaffoldingInput {
  readonly domain: string;
  readonly domainMastery: number;
  readonly independentStreakCount: number;
  readonly agencySignals: HumanAgencySignals;
}

type ZpdTier = 'active_guidance' | 'light_prompt' | 'silent_witness' | 'next_frontier_stretch';

interface ZpdScaffoldingDecision {
  readonly domain: string;
  readonly tier: ZpdTier;
  readonly zpdReadiness: number;
  readonly agencyScore: number;
  readonly dependencyRisk: number;
  readonly targetChallengeDifficulty: number;
  readonly stepBackReason: string;
}

const round4 = (v: number): number => Number(v.toFixed(4));
const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));

/**
 * Evaluates an intra-personal Ulysses contract via hyperbolic discounting
 * V(t) = R / (1 + k * t), using a heuristic stress-steepening multiplier
 * kPresent = kCalm * (1 + 10 * stress^2) to detect temporary preference reversals.
 */
export function evaluateUlyssesContract(input: UlyssesContractInput): UlyssesContractDecision {
  const kCalm = clamp(input.calmDiscountRateK ?? 0.02, 0.001, 0.5);
  const stress = clamp(input.currentFatigueStress, 0, 1);
  const delay = Math.max(0.1, input.delayHours);
  const kPresent = kCalm * (1 + 10 * stress * stress);

  const calmDiscountedValue = round4(input.delayedLongTermReward / (1 + kCalm * delay));
  const presentDiscountedValue = round4(input.delayedLongTermReward / (1 + kPresent * delay));

  if (input.safetyHold === true) {
    return {
      reversalDetected: false,
      action: 'suppressed',
      safetySuppressed: true,
      calmDiscountedValue,
      presentDiscountedValue,
      coolingOffUntilIso: null,
      reminder: 'Safety hold active; Ulysses contract cooling-off is suppressed.',
    };
  }

  const calmPrefersLongTerm = calmDiscountedValue > input.immediateReward;
  const presentPrefersImmediate = presentDiscountedValue < input.immediateReward;
  const reversalDetected = calmPrefersLongTerm && presentPrefersImmediate;

  const coolingHours = clamp(input.coolingOffHours ?? 12, 1, 72);
  const baseMs = Date.parse(input.nowIso);
  const untilMs = (Number.isFinite(baseMs) ? baseMs : Date.now()) + coolingHours * 3600_000;
  const coolingOffUntilIso = reversalDetected ? new Date(untilMs).toISOString() : null;
  const label = input.contractLabel.trim().slice(0, 120);

  return {
    reversalDetected,
    action: reversalDetected ? 'hold_cooling_off' : 'allow',
    safetySuppressed: false,
    calmDiscountedValue,
    presentDiscountedValue,
    coolingOffUntilIso,
    reminder: reversalDetected
      ? `Your calm self set a guardrail ("${label}"). Stress is steepening short-term discounting—pausing ${coolingHours}h before committing.`
      : `Current choice aligns with your calm-self valuation for "${label}"; no cooling-off hold needed.`,
  };
}

/**
 * Models Level-0 (self), Level-1 (estimated other), and Level-2 (what other
 * thinks self wants) beliefs to pinpoint asymmetric misunderstandings and
 * surface the highest joint-value Pareto bridge.
 */
export function analyzeRelationshipToM(input: RelationshipToMInput): RelationshipToMAnalysis {
  const axes = input.axes.slice(0, 8);
  let worstAxis = axes[0]?.axis ?? 'shared_goal';
  let maxGap = -1;
  let bestAxis = axes[0]?.axis ?? 'shared_goal';
  let bestJoint = -1;

  for (const item of axes) {
    const s = clamp(item.selfPriority, 0, 1);
    const o = clamp(item.estimatedOtherPriority, 0, 1);
    const l2 = clamp(item.whatOtherThinksSelfWants, 0, 1);
    const gap = Math.abs(l2 - s);
    const joint = Math.sqrt(s * o);
    if (gap > maxGap) {
      maxGap = gap;
      worstAxis = item.axis.trim().slice(0, 80);
    }
    if (joint > bestJoint) {
      bestJoint = joint;
      bestAxis = item.axis.trim().slice(0, 80);
    }
  }

  const gapRounded = round4(Math.max(0, maxGap));
  const jointRounded = round4(Math.max(0, bestJoint));
  const conflictRisk: 'low' | 'moderate' | 'high' =
    gapRounded >= 0.45 ? 'high' : gapRounded >= 0.25 ? 'moderate' : 'low';
  const other = input.otherLabel.trim().slice(0, 48) || 'them';

  const thirtySecondOpening =
    conflictRisk === 'low'
      ? `With ${other}, lead with your shared win on "${bestAxis}"—expectations are closely aligned.`
      : `Before negotiating with ${other}, clear the Level-2 gap on "${worstAxis}": "I want to make sure it doesn't feel like I'm pushing on ${worstAxis}—what I actually care most about building together is ${bestAxis}."`;

  return {
    misunderstandingAxis: worstAxis,
    maxExpectationGap: gapRounded,
    paretoBridgeAxis: bestAxis,
    paretoJointValue: jointRounded,
    conflictRisk,
    thirtySecondOpening,
  };
}

/**
 * Computes Zone of Proximal Development (ZPD) dynamic fading scaffolding by
 * composing domain mastery, independent streak, and canonical Human-Agency
 * scores so Ferni deliberately steps back as user competence rises.
 */
export function evaluateZpdScaffolding(input: ZpdScaffoldingInput): ZpdScaffoldingDecision {
  const mastery = clamp(input.domainMastery, 0, 1);
  const streakNorm = clamp(input.independentStreakCount / 7, 0, 1);
  const agency = evaluateHumanAgency(input.agencySignals);
  const zpdReadiness = round4(0.45 * mastery + 0.35 * agency.agencyScore + 0.2 * streakNorm);
  const domain = input.domain.trim().slice(0, 64) || 'general';

  if (input.agencySignals.safetyHold === true) {
    return {
      domain,
      tier: 'silent_witness',
      zpdReadiness,
      agencyScore: agency.agencyScore,
      dependencyRisk: agency.dependencyRisk,
      targetChallengeDifficulty: round4(mastery),
      stepBackReason: 'Safety hold active; scaffolding paused.',
    };
  }

  let tier: ZpdTier;
  let stepBackReason: string;
  if (agency.dependencyRisk >= 0.55) {
    tier = zpdReadiness >= 0.55 ? 'silent_witness' : 'light_prompt';
    stepBackReason =
      'Elevated AI dependency risk detected; deliberately fading support to strengthen independent judgment.';
  } else if (zpdReadiness >= 0.8) {
    tier = 'next_frontier_stretch';
    stepBackReason =
      'High mastery and independent agency; step back from hand-holding and offer one self-directed stretch frontier.';
  } else if (zpdReadiness >= 0.6) {
    tier = 'silent_witness';
    stepBackReason =
      'User is executing reliably on their own; hold quiet space and celebrate autonomy after completion.';
  } else if (zpdReadiness >= 0.35) {
    tier = 'light_prompt';
    stepBackReason =
      'Emerging fluency; provide only a single orienting question rather than a full step-by-step plan.';
  } else {
    tier = 'active_guidance';
    stepBackReason =
      'Early skill acquisition in this domain; offer clear structured scaffolding with an explicit fade plan.';
  }

  const targetChallengeDifficulty = round4(
    clamp(mastery + (tier === 'next_frontier_stretch' ? 0.14 : 0.08), 0.15, 0.96)
  );

  return {
    domain,
    tier,
    zpdReadiness,
    agencyScore: agency.agencyScore,
    dependencyRisk: agency.dependencyRisk,
    targetChallengeDifficulty,
    stepBackReason,
  };
}
