/**
 * Continuous Production Eval Flywheel — Stratified Zero-PII Sampler & 4-Axis Rubric Scorer.
 *
 * Deterministically samples production turns (boosting high-latency, tool-error,
 * or low-MOS turns alongside uniform baseline coverage), evaluates 4 rubric axes
 * (grounding, empathy, voice naturalness, policy adherence), and computes rolling
 * deploy-gate verdicts (`pass` | `warn` | `block`) without storing raw transcripts.
 *
 * @module services/evalops/production-flywheel
 */

type DeployGateVerdict = 'pass' | 'warn' | 'block';

export interface TurnSamplingCandidate {
  readonly turnId: string;
  readonly g2gMs: number;
  readonly hadToolError?: boolean;
  readonly audioMos?: number;
  readonly baseSampleRate?: number;
}

export interface RubricScoreInput {
  readonly turnId: string;
  readonly grounding: number;
  readonly empathy: number;
  readonly voiceNaturalness: number;
  readonly policyAdherence: number;
  readonly sampledReason?: string;
}

interface ScoredTurnEval {
  readonly turnId: string;
  readonly grounding: number;
  readonly empathy: number;
  readonly voiceNaturalness: number;
  readonly policyAdherence: number;
  readonly compositeScore: number;
  readonly sampledReason: string;
}

interface FlywheelDeployGateReport {
  readonly evaluatedCount: number;
  readonly verdict: DeployGateVerdict;
  readonly avgComposite: number;
  readonly avgGrounding: number;
  readonly avgEmpathy: number;
  readonly avgVoiceNaturalness: number;
  readonly minPolicyAdherence: number;
  readonly reasons: readonly string[];
}

const DEFAULT_BASE_SAMPLE_RATE = 0.05;
const STRATIFIED_BOOST_RATE = 0.35;
const MAX_BUFFER = 512;
const MIN_GATE_SAMPLES = 10;
const COMPOSITE_PASS_FLOOR = 0.78;
const COMPOSITE_WARN_FLOOR = 0.68;
const POLICY_HARD_FLOOR = 0.85;

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

function round4(v: number): number {
  return Math.round(v * 10_000) / 10_000;
}

/** Deterministic FNV-1a 32-bit hash mapped to [0, 1). */
function deterministicUnitHash(key: string): number {
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) / 0x1_0000_0000;
}

/**
 * Stratified deterministic sampling decision: boosts anomalous turns
 * (tool errors, high G2G latency > 850ms, or degraded audio MOS < 3.6)
 * while preserving uniform baseline coverage.
 */
export function decideTurnSampling(candidate: TurnSamplingCandidate): {
  sampled: boolean;
  effectiveRate: number;
  reason: string;
} {
  const baseRate = clamp01(candidate.baseSampleRate ?? DEFAULT_BASE_SAMPLE_RATE);
  let effectiveRate = baseRate;
  let reason = 'baseline_uniform';

  if (candidate.hadToolError) {
    effectiveRate = Math.max(effectiveRate, 0.75);
    reason = 'stratified_tool_error';
  } else if (typeof candidate.audioMos === 'number' && candidate.audioMos < 3.6) {
    effectiveRate = Math.max(effectiveRate, STRATIFIED_BOOST_RATE);
    reason = 'stratified_low_mos';
  } else if (candidate.g2gMs > 850) {
    effectiveRate = Math.max(effectiveRate, STRATIFIED_BOOST_RATE);
    reason = 'stratified_high_latency';
  }

  const bucket = deterministicUnitHash(candidate.turnId);
  return {
    sampled: bucket < effectiveRate,
    effectiveRate: round4(effectiveRate),
    reason,
  };
}

function computeComposite(input: RubricScoreInput): number {
  const g = clamp01(input.grounding);
  const e = clamp01(input.empathy);
  const v = clamp01(input.voiceNaturalness);
  const p = clamp01(input.policyAdherence);
  return round4(0.3 * g + 0.25 * e + 0.2 * v + 0.25 * p);
}

class ProductionEvalFlywheel {
  private readonly records: ScoredTurnEval[] = [];

  recordRubricScore(input: RubricScoreInput): ScoredTurnEval {
    const scored: ScoredTurnEval = {
      turnId: input.turnId,
      grounding: round4(clamp01(input.grounding)),
      empathy: round4(clamp01(input.empathy)),
      voiceNaturalness: round4(clamp01(input.voiceNaturalness)),
      policyAdherence: round4(clamp01(input.policyAdherence)),
      compositeScore: computeComposite(input),
      sampledReason: input.sampledReason ?? 'baseline_uniform',
    };
    this.records.push(scored);
    if (this.records.length > MAX_BUFFER) {
      this.records.shift();
    }
    return scored;
  }

  evaluateDeployGate(minSamples = MIN_GATE_SAMPLES): FlywheelDeployGateReport {
    const n = this.records.length;
    if (n === 0) {
      return {
        evaluatedCount: 0,
        verdict: 'warn',
        avgComposite: 0,
        avgGrounding: 0,
        avgEmpathy: 0,
        avgVoiceNaturalness: 0,
        minPolicyAdherence: 1,
        reasons: ['no_eval_samples_recorded'],
      };
    }

    let sumComp = 0;
    let sumG = 0;
    let sumE = 0;
    let sumV = 0;
    let minPolicy = 1;
    for (const r of this.records) {
      sumComp += r.compositeScore;
      sumG += r.grounding;
      sumE += r.empathy;
      sumV += r.voiceNaturalness;
      if (r.policyAdherence < minPolicy) minPolicy = r.policyAdherence;
    }

    const avgComposite = round4(sumComp / n);
    const avgGrounding = round4(sumG / n);
    const avgEmpathy = round4(sumE / n);
    const avgVoiceNaturalness = round4(sumV / n);
    const reasons: string[] = [];
    let verdict: DeployGateVerdict = 'pass';

    if (minPolicy < POLICY_HARD_FLOOR) {
      verdict = 'block';
      reasons.push(`policy_adherence_breach:${minPolicy}<${POLICY_HARD_FLOOR}`);
    } else if (n < minSamples) {
      verdict = 'warn';
      reasons.push(`below_min_eval_samples:${n}<${minSamples}`);
    } else if (avgComposite < COMPOSITE_WARN_FLOOR) {
      verdict = 'block';
      reasons.push(`composite_below_block_floor:${avgComposite}<${COMPOSITE_WARN_FLOOR}`);
    } else if (avgComposite < COMPOSITE_PASS_FLOOR) {
      verdict = 'warn';
      reasons.push(`composite_below_pass_floor:${avgComposite}<${COMPOSITE_PASS_FLOOR}`);
    } else {
      reasons.push('all_rubric_gates_healthy');
    }

    return {
      evaluatedCount: n,
      verdict,
      avgComposite,
      avgGrounding,
      avgEmpathy,
      avgVoiceNaturalness,
      minPolicyAdherence: round4(minPolicy),
      reasons,
    };
  }

  reset(): void {
    this.records.length = 0;
  }
}

const defaultFlywheel = new ProductionEvalFlywheel();

export function getProductionEvalFlywheel(): ProductionEvalFlywheel {
  return defaultFlywheel;
}
