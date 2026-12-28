/**
 * Strict payload validators for Frontier 2027 Cognitive Coaching routes.
 * Prevents unbounded allocations (e.g., oversized bandit dim) and malformed state crashes.
 *
 * @module servers/api/routes/frontier-coaching-validators
 */

import {
  COACHING_ARMS,
  type ActiveInferenceCandidate,
  type CausalUpliftBanditState,
  type CoachingArm,
  type TraitStateSnapshot,
} from '../../../services/cognitive/index.js';

const MAX_BANDIT_DIM = 16;
const MAX_QUESTIONS = 32;
const MAX_RESIDUALS = 32;

export function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

export function isCoachingArm(value: unknown): value is CoachingArm {
  return typeof value === 'string' && (COACHING_ARMS as readonly string[]).includes(value);
}

function parseBelief(raw: unknown): {
  mean: number;
  variance: number;
  samples: number;
  residuals: number[];
} | null {
  if (!isPlainObject(raw)) return null;
  if (!isFiniteNum(raw.mean) || !isFiniteNum(raw.variance) || raw.variance < 0) return null;
  if (typeof raw.samples !== 'number' || !Number.isInteger(raw.samples) || raw.samples < 0) {
    return null;
  }
  if (!Array.isArray(raw.residuals) || raw.residuals.length > MAX_RESIDUALS) return null;
  if (!raw.residuals.every(isFiniteNum)) return null;
  return {
    mean: raw.mean,
    variance: raw.variance,
    samples: raw.samples,
    residuals: [...raw.residuals],
  };
}

export function parseSnapshot(raw: unknown): TraitStateSnapshot | null {
  if (!isPlainObject(raw) || !isFiniteNum(raw.updatedAtMs)) return null;
  if (!isPlainObject(raw.traits) || !isPlainObject(raw.liveState)) return null;
  const t = raw.traits;
  const s = raw.liveState;
  const directnessPreference = parseBelief(t.directnessPreference);
  const challengeAppetite = parseBelief(t.challengeAppetite);
  const planningHorizon = parseBelief(t.planningHorizon);
  const riskTolerance = parseBelief(t.riskTolerance);
  const morningEnergyBias = parseBelief(t.morningEnergyBias);
  const cognitiveLoad = parseBelief(s.cognitiveLoad);
  const stressLevel = parseBelief(s.stressLevel);
  const energyReserve = parseBelief(s.energyReserve);
  const socialBattery = parseBelief(s.socialBattery);
  const receptivity = parseBelief(s.receptivity);
  if (
    !directnessPreference ||
    !challengeAppetite ||
    !planningHorizon ||
    !riskTolerance ||
    !morningEnergyBias ||
    !cognitiveLoad ||
    !stressLevel ||
    !energyReserve ||
    !socialBattery ||
    !receptivity
  ) {
    return null;
  }
  return {
    updatedAtMs: raw.updatedAtMs,
    traits: {
      directnessPreference,
      challengeAppetite,
      planningHorizon,
      riskTolerance,
      morningEnergyBias,
    },
    liveState: {
      cognitiveLoad,
      stressLevel,
      energyReserve,
      socialBattery,
      receptivity,
    },
  };
}

function parseArmModel(
  raw: unknown,
  dim: number
): { aInv: number[][]; b: number[]; pulls: number } | null {
  if (!isPlainObject(raw)) return null;
  const { aInv, b, pulls } = raw;
  if (typeof pulls !== 'number' || !Number.isInteger(pulls) || pulls < 0) return null;
  if (!Array.isArray(b) || b.length !== dim || !b.every(isFiniteNum)) return null;
  if (!Array.isArray(aInv) || aInv.length !== dim) return null;
  const mat: number[][] = [];
  for (const row of aInv) {
    if (!Array.isArray(row) || row.length !== dim || !row.every(isFiniteNum)) return null;
    mat.push([...row]);
  }
  return { aInv: mat, b: [...b], pulls };
}

export function parseBanditState(raw: unknown): CausalUpliftBanditState | null {
  if (!isPlainObject(raw)) return null;
  const { dim, alpha, arms } = raw;
  if (typeof dim !== 'number' || !Number.isInteger(dim) || dim < 1 || dim > MAX_BANDIT_DIM) {
    return null;
  }
  if (!isFiniteNum(alpha) || alpha < 0 || alpha > 10) return null;
  if (!isPlainObject(arms) || Object.keys(arms).length !== COACHING_ARMS.length) return null;

  const socratic_question = parseArmModel(arms.socratic_question, dim);
  const direct_challenge = parseArmModel(arms.direct_challenge, dim);
  const warm_reflection = parseArmModel(arms.warm_reflection, dim);
  const micro_step = parseArmModel(arms.micro_step, dim);
  const intentional_silence = parseArmModel(arms.intentional_silence, dim);
  if (
    !socratic_question ||
    !direct_challenge ||
    !warm_reflection ||
    !micro_step ||
    !intentional_silence
  ) {
    return null;
  }
  return {
    dim,
    alpha,
    arms: {
      socratic_question,
      direct_challenge,
      warm_reflection,
      micro_step,
      intentional_silence,
    },
  };
}

export function parseContextVector(raw: unknown): number[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_BANDIT_DIM) return null;
  return raw.every(isFiniteNum) ? raw : null;
}

export function parseQuestionCandidates(raw: unknown): ActiveInferenceCandidate[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_QUESTIONS) return null;
  const out: ActiveInferenceCandidate[] = [];
  for (const item of raw) {
    if (!isPlainObject(item)) return null;
    if (
      typeof item.id !== 'string' ||
      item.id.trim().length === 0 ||
      item.id.length > 64 ||
      typeof item.question !== 'string' ||
      item.question.trim().length === 0 ||
      item.question.length > 240
    ) {
      return null;
    }
    if (
      !isFiniteNum(item.epistemicGain) ||
      !isFiniteNum(item.pragmaticValue) ||
      !isFiniteNum(item.frictionCost)
    ) {
      return null;
    }
    out.push({
      id: item.id,
      question: item.question,
      epistemicGain: item.epistemicGain,
      pragmaticValue: item.pragmaticValue,
      frictionCost: item.frictionCost,
    });
  }
  return out;
}
