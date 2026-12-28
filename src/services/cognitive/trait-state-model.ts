/**
 * Hierarchical Trait-State Bayesian Kalman Filter with Conformal Calibration.
 *
 * Separates slow-drifting stable traits (directness, challenge appetite,
 * planning horizon, risk tolerance, morning bias) from fast-moving transient
 * states (cognitive load, stress, energy reserve, social battery, receptivity)
 * so one exhausting day shifts live coaching tone without corrupting long-term
 * trait beliefs.
 *
 * Pure L3 domain module: zero Firestore, vendor SDK, or env-flag imports.
 *
 * @module services/cognitive/trait-state-model
 */

const TRAIT_KEYS = [
  'directnessPreference',
  'challengeAppetite',
  'planningHorizon',
  'riskTolerance',
  'morningEnergyBias',
] as const;

type TraitKey = (typeof TRAIT_KEYS)[number];

const STATE_KEYS = [
  'cognitiveLoad',
  'stressLevel',
  'energyReserve',
  'socialBattery',
  'receptivity',
] as const;

type StateKey = (typeof STATE_KEYS)[number];

interface GaussianBelief {
  readonly mean: number;
  readonly variance: number;
  readonly samples: number;
  /** Recent absolute prediction errors for distribution-free split-conformal intervals. */
  readonly residuals: readonly number[];
}

export interface TraitStateSnapshot {
  readonly traits: Readonly<Record<TraitKey, GaussianBelief>>;
  readonly liveState: Readonly<Record<StateKey, GaussianBelief>>;
  readonly updatedAtMs: number;
}

export interface TraitStateObservation {
  readonly traitSignals?: Partial<Record<TraitKey, number>>;
  readonly stateSignals?: Partial<Record<StateKey, number>>;
  /** Optional wearable/calendar passive cues fused into live state. */
  readonly sleepHours?: number;
  readonly meetingCountToday?: number;
  readonly observedAtMs?: number;
}

interface CalibratedInterval {
  readonly mean: number;
  readonly lower: number;
  readonly upper: number;
  readonly uncertainty: number;
}

const MAX_RESIDUALS = 32;
const TRAIT_PROCESS_NOISE_PER_DAY = 0.0015;
const TRAIT_OBS_VARIANCE = 0.18;
const STATE_PROCESS_NOISE_PER_HOUR = 0.035;
const STATE_OBS_VARIANCE = 0.03;

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function makeDefaultBelief(mean = 0.5, variance = 0.09): GaussianBelief {
  return { mean, variance, samples: 0, residuals: [] };
}

export function createInitialTraitState(nowMs = Date.now()): TraitStateSnapshot {
  return {
    traits: {
      directnessPreference: makeDefaultBelief(0.5, 0.08),
      challengeAppetite: makeDefaultBelief(0.5, 0.08),
      planningHorizon: makeDefaultBelief(0.5, 0.08),
      riskTolerance: makeDefaultBelief(0.5, 0.08),
      morningEnergyBias: makeDefaultBelief(0.5, 0.08),
    },
    liveState: {
      cognitiveLoad: makeDefaultBelief(0.4, 0.12),
      stressLevel: makeDefaultBelief(0.35, 0.12),
      energyReserve: makeDefaultBelief(0.65, 0.12),
      socialBattery: makeDefaultBelief(0.6, 0.12),
      receptivity: makeDefaultBelief(0.6, 0.12),
    },
    updatedAtMs: nowMs,
  };
}

function kalmanStep(
  prior: GaussianBelief,
  obs: number,
  processNoise: number,
  obsVariance: number
): GaussianBelief {
  const clampedObs = clamp01(obs);
  const predVar = Math.min(0.25, prior.variance + processNoise);
  const residual = Math.abs(clampedObs - prior.mean);
  const gain = predVar / (predVar + obsVariance);
  const nextMean = clamp01(prior.mean + gain * (clampedObs - prior.mean));
  const nextVar = Math.max(1e-4, (1 - gain) * predVar);
  const nextResiduals = [...prior.residuals, Number(residual.toFixed(5))].slice(-MAX_RESIDUALS);
  return {
    mean: Number(nextMean.toFixed(6)),
    variance: Number(nextVar.toFixed(6)),
    samples: prior.samples + 1,
    residuals: nextResiduals,
  };
}

/**
 * Computes a distribution-free split-conformal interval when >= 4 residuals
 * exist, falling back to a Gaussian 90% interval on cold start.
 */
export function conformalInterval(belief: GaussianBelief, alpha = 0.1): CalibratedInterval {
  let halfWidth: number;
  if (belief.residuals.length >= 4) {
    const sorted = [...belief.residuals].sort((a, b) => a - b);
    const rank = Math.min(
      sorted.length - 1,
      Math.max(0, Math.ceil((1 - alpha) * (sorted.length + 1)) - 1)
    );
    halfWidth = sorted[rank] ?? Math.sqrt(belief.variance) * 1.645;
  } else {
    halfWidth = Math.sqrt(belief.variance) * 1.645;
  }
  const lower = clamp01(belief.mean - halfWidth);
  const upper = clamp01(belief.mean + halfWidth);
  return {
    mean: Number(belief.mean.toFixed(4)),
    lower: Number(lower.toFixed(4)),
    upper: Number(upper.toFixed(4)),
    uncertainty: Number((upper - lower).toFixed(4)),
  };
}

/**
 * Updates slow trait beliefs and fast live-state beliefs from multi-modal
 * observations (explicit turn signals, sleep hours, calendar meeting density).
 */
export function updateTraitState(
  snapshot: TraitStateSnapshot,
  obs: TraitStateObservation
): TraitStateSnapshot {
  const nowMs = obs.observedAtMs ?? Date.now();
  const elapsedHours = Math.max(0, (nowMs - snapshot.updatedAtMs) / 3_600_000);
  const elapsedDays = elapsedHours / 24;

  const traits = { ...snapshot.traits };
  for (const key of TRAIT_KEYS) {
    const val = obs.traitSignals?.[key];
    if (typeof val === 'number' && Number.isFinite(val)) {
      traits[key] = kalmanStep(
        traits[key],
        val,
        TRAIT_PROCESS_NOISE_PER_DAY * Math.min(30, elapsedDays),
        TRAIT_OBS_VARIANCE
      );
    }
  }

  const fusedStateSignals: Partial<Record<StateKey, number>> = { ...obs.stateSignals };
  if (
    typeof obs.sleepHours === 'number' &&
    Number.isFinite(obs.sleepHours) &&
    fusedStateSignals.energyReserve === undefined
  ) {
    fusedStateSignals.energyReserve = clamp01((obs.sleepHours - 3.5) / 5);
  }
  if (
    typeof obs.meetingCountToday === 'number' &&
    Number.isFinite(obs.meetingCountToday) &&
    fusedStateSignals.cognitiveLoad === undefined
  ) {
    fusedStateSignals.cognitiveLoad = clamp01(obs.meetingCountToday / 8);
  }

  const liveState = { ...snapshot.liveState };
  for (const key of STATE_KEYS) {
    const val = fusedStateSignals[key];
    if (typeof val === 'number' && Number.isFinite(val)) {
      liveState[key] = kalmanStep(
        liveState[key],
        val,
        STATE_PROCESS_NOISE_PER_HOUR * Math.min(24, elapsedHours),
        STATE_OBS_VARIANCE
      );
    }
  }

  return { traits, liveState, updatedAtMs: nowMs };
}

/** Builds a compact 5D context vector suitable for downstream uplift bandits. */
export function toCoachingContextVector(snapshot: TraitStateSnapshot): readonly number[] {
  return [
    1, // bias term
    snapshot.liveState.energyReserve.mean,
    snapshot.liveState.stressLevel.mean,
    snapshot.liveState.cognitiveLoad.mean,
    snapshot.traits.challengeAppetite.mean,
  ];
}
