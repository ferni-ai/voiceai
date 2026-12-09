/**
 * Bounded Platt / logistic probability recalibration and safe `(0.01, 0.99)` clamping.
 *
 * Pure math module: zero Firestore imports, zero logging.
 *
 * @module intelligence/prediction/platt-scaling
 */

import type { CalibrationObservation, PlattParameters } from './types.js';

export const PROBABILITY_MIN = 0.011;
export const PROBABILITY_MAX = 0.989;
const DEFAULT_MIN_FIT_SAMPLES = 5;
const PLATT_SLOPE_MIN = 0.25;
const PLATT_SLOPE_MAX = 2.5;
const PLATT_INTERCEPT_MIN = -3.0;
const PLATT_INTERCEPT_MAX = 3.0;
const L2_REGULARIZATION = 0.05;
const MAX_GRADIENT_STEPS = 80;

export const round6 = (n: number): number => Math.round(n * 1_000_000) / 1_000_000;

/** Clamp any probability strictly inside `(0.01, 0.99)`. */
export function clampProbability(probability: number): number {
  if (!Number.isFinite(probability)) return PROBABILITY_MIN;
  if (probability < PROBABILITY_MIN) return PROBABILITY_MIN;
  if (probability > PROBABILITY_MAX) return PROBABILITY_MAX;
  return round6(probability);
}

const logit = (p: number): number => {
  const c = clampProbability(p);
  return Math.log(c / (1 - c));
};

const sigmoid = (z: number): number => {
  if (z >= 0) return 1 / (1 + Math.exp(-z));
  const ez = Math.exp(z);
  return ez / (1 + ez);
};

/** Apply bounded Platt / logistic recalibration, clamped strictly inside `(0.01, 0.99)`. */
export function calibrateProbability(
  rawProbability: number,
  platt?: Pick<PlattParameters, 'slope' | 'intercept'>
): number {
  const safeRaw = clampProbability(rawProbability);
  if (!platt || !Number.isFinite(platt.slope) || !Number.isFinite(platt.intercept)) return safeRaw;
  const slope = Math.max(PLATT_SLOPE_MIN, Math.min(PLATT_SLOPE_MAX, platt.slope));
  const intercept = Math.max(PLATT_INTERCEPT_MIN, Math.min(PLATT_INTERCEPT_MAX, platt.intercept));
  return clampProbability(sigmoid(slope * logit(safeRaw) + intercept));
}

function meanBrier(obs: readonly CalibrationObservation[]): number {
  if (obs.length === 0) return 0;
  let sum = 0;
  for (const o of obs) {
    const d = o.predictedProbability - o.realizedScore;
    sum += d * d;
  }
  return round6(sum / obs.length);
}

/**
 * Fit bounded Platt scaling parameters `(slope, intercept)` on log-odds via regularized
 * logistic gradient descent. Falls back to identity if below `minSamples` or if Brier worsens.
 */
export function fitPlattOnScored(
  scored: readonly CalibrationObservation[],
  minSamples: number = DEFAULT_MIN_FIT_SAMPLES
): PlattParameters {
  const brierBefore = meanBrier(scored);
  if (scored.length < minSamples) {
    return {
      slope: 1,
      intercept: 0,
      fittedSamples: scored.length,
      brierBefore,
      brierAfter: brierBefore,
    };
  }

  const xs = scored.map((o) => logit(o.predictedProbability));
  const ys = scored.map((o) => Math.max(0, Math.min(1, o.realizedScore)));
  let slope = 1;
  let intercept = 0;

  for (let step = 0; step < MAX_GRADIENT_STEPS; step++) {
    let gradA = 0;
    let gradB = 0;
    for (let i = 0; i < xs.length; i++) {
      const err = sigmoid(slope * xs[i]! + intercept) - ys[i]!;
      gradA += err * xs[i]!;
      gradB += err;
    }
    gradA = gradA / xs.length + L2_REGULARIZATION * (slope - 1);
    gradB = gradB / xs.length + L2_REGULARIZATION * intercept;
    slope = Math.max(PLATT_SLOPE_MIN, Math.min(PLATT_SLOPE_MAX, slope - 0.25 * gradA));
    intercept = Math.max(
      PLATT_INTERCEPT_MIN,
      Math.min(PLATT_INTERCEPT_MAX, intercept - 0.25 * gradB)
    );
  }

  const brierAfter = meanBrier(
    scored.map((o) => ({
      ...o,
      predictedProbability: calibrateProbability(o.predictedProbability, { slope, intercept }),
    }))
  );
  if (brierAfter > brierBefore) {
    return {
      slope: 1,
      intercept: 0,
      fittedSamples: scored.length,
      brierBefore,
      brierAfter: brierBefore,
    };
  }
  return {
    slope: round6(slope),
    intercept: round6(intercept),
    fittedSamples: scored.length,
    brierBefore,
    brierAfter,
  };
}
