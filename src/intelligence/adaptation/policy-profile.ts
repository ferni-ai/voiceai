/**
 * Interpretable Interaction Policy Profile schema, safety fail-closed guard,
 * neutral defaults, caller inspection, and reset helpers.
 *
 * @module intelligence/adaptation/policy-profile
 */

import { createLogger } from '../../utils/safe-logger.js';
import {
  DEFAULT_ENDPOINTING_POLICY,
  resetEndpointingPolicy,
  type EndpointingPolicy,
} from './endpointing-calibrator.js';
import {
  POLICY_DIMENSIONS,
  type CircadianOutreachWindow,
  type PolicyDimension,
} from './pahf-loop.js';

const log = createLogger({ module: 'policy-profile' });

export interface AccountSafetyStatus {
  readonly minorHeld: boolean;
  readonly activeCrisis: boolean;
  readonly guardReadable: boolean;
}

export interface SafetyBlockResult {
  readonly blocked: boolean;
  readonly reason: 'minor_held' | 'active_crisis' | 'guard_unreadable' | null;
}

export interface InteractionPolicyProfile {
  readonly v: 2;
  /** Backward-compatible StyleProfile multipliers in [0.5, 1.5]. */
  readonly replyLength: number;
  readonly laugh: number;
  readonly opinion: number;
  readonly filler: number;
  /** Interpretable ID-TAP dimensions in [0.05, 0.95] (neutral = 0.5). */
  readonly dimensions: Readonly<Record<PolicyDimension, number>>;
  /** Per-dimension uncertainty in [0, 1] shrinking across observed calls. */
  readonly uncertainty: Readonly<Record<PolicyDimension, number>>;
  /** Learned preferred local outreach window. */
  readonly circadianOutreachWindow: CircadianOutreachWindow;
  /** Co-located per-caller endpointing patience policy. */
  readonly endpointing: EndpointingPolicy;
  readonly callsObserved: number;
  readonly lastRewardScore: number;
  readonly lastDrift: number;
  readonly converged: boolean;
  readonly updatedAt: string;
  readonly resetAt?: string;
}

export interface InspectedDimension {
  readonly dimension: PolicyDimension;
  readonly value: number;
  readonly label: string;
  readonly summary: string;
}

export interface InspectedPolicyView {
  readonly version: 2;
  readonly dimensions: readonly InspectedDimension[];
  readonly circadianWindow: CircadianOutreachWindow;
  readonly endpointing: Pick<EndpointingPolicy, 'endThreshold' | 'pauseHold' | 'converged'>;
  readonly callsObserved: number;
  readonly converged: boolean;
  readonly updatedAt: string;
  readonly canReset: true;
}

const DEFAULT_CIRCADIAN: Readonly<CircadianOutreachWindow> = Object.freeze({
  startHour: 9,
  endHour: 20,
  confidence: 0,
});

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

export function projectStyleMultipliers(dims: Readonly<Record<PolicyDimension, number>>): {
  replyLength: number;
  laugh: number;
  opinion: number;
  filler: number;
} {
  return {
    replyLength: round4(clamp(1.5 - dims.utterance_brevity, 0.5, 1.5)),
    laugh: round4(clamp(0.5 + dims.humor_density, 0.5, 1.5)),
    opinion: round4(clamp(0.5 + 0.5 * dims.directness + 0.5 * dims.challenge_tolerance, 0.5, 1.5)),
    filler: round4(clamp(1.5 - 0.6 * dims.directness - 0.4 * dims.utterance_brevity, 0.5, 1.5)),
  };
}

/** Fail-closed guard: any minorHeld, activeCrisis, or unreadable safety status blocks all writes. */
export function isLearnerWriteBlocked(
  safety: AccountSafetyStatus | null | undefined
): SafetyBlockResult {
  if (!safety || safety.guardReadable !== true) {
    return { blocked: true, reason: 'guard_unreadable' };
  }
  if (safety.minorHeld === true) {
    return { blocked: true, reason: 'minor_held' };
  }
  if (safety.activeCrisis === true) {
    return { blocked: true, reason: 'active_crisis' };
  }
  return { blocked: false, reason: null };
}

export function createNeutralInteractionPolicy(
  nowIso = '1970-01-01T00:00:00.000Z'
): InteractionPolicyProfile {
  const dimensions: Record<PolicyDimension, number> = {
    directness: 0.5,
    challenge_tolerance: 0.5,
    utterance_brevity: 0.5,
    socratic_vs_directive: 0.5,
    humor_density: 0.5,
  };
  const uncertainty: Record<PolicyDimension, number> = {
    directness: 0.9,
    challenge_tolerance: 0.9,
    utterance_brevity: 0.9,
    socratic_vs_directive: 0.9,
    humor_density: 0.9,
  };
  return {
    v: 2,
    ...projectStyleMultipliers(dimensions),
    dimensions,
    uncertainty,
    circadianOutreachWindow: { ...DEFAULT_CIRCADIAN },
    endpointing: {
      ...DEFAULT_ENDPOINTING_POLICY,
      pauseHold: { ...DEFAULT_ENDPOINTING_POLICY.pauseHold },
      updatedAt: nowIso,
    },
    callsObserved: 0,
    lastRewardScore: 0,
    lastDrift: 0,
    converged: false,
    updatedAt: nowIso,
  };
}

export function resetInteractionPolicy(nowIso: string): InteractionPolicyProfile {
  const neutral = createNeutralInteractionPolicy(nowIso);
  log.info({ reset: true }, 'Reset interaction policy profile to neutral defaults');
  return {
    ...neutral,
    endpointing: resetEndpointingPolicy(nowIso),
    resetAt: nowIso,
  };
}

const LABELS: Readonly<Record<PolicyDimension, { low: string; mid: string; high: string }>> = {
  directness: { low: 'Gentle & exploratory', mid: 'Balanced candor', high: 'Direct & concise' },
  challenge_tolerance: {
    low: 'Supportive first',
    mid: 'Calibrated pushback',
    high: 'Welcomes strong challenge',
  },
  utterance_brevity: {
    low: 'Fuller explanations',
    mid: 'Natural conversational length',
    high: 'Brief & punchy',
  },
  socratic_vs_directive: {
    low: 'Reflective questions',
    mid: 'Mix of questions & ideas',
    high: 'Concrete next steps',
  },
  humor_density: {
    low: 'Grounded & calm',
    mid: 'Occasional warmth & humor',
    high: 'Playful & witty',
  },
};

/** Renders a 100% caller-inspectable view of the learned interaction profile. */
export function inspectInteractionPolicy(profile: InteractionPolicyProfile): InspectedPolicyView {
  const dimensions: InspectedDimension[] = POLICY_DIMENSIONS.map((dim) => {
    const value = round4(clamp(profile.dimensions[dim], 0, 1));
    const bucket = value < 0.38 ? 'low' : value > 0.62 ? 'high' : 'mid';
    const label = LABELS[dim][bucket];
    return { dimension: dim, value, label, summary: `${label} (${Math.round(value * 100)}%)` };
  });
  return {
    version: 2,
    dimensions,
    circadianWindow: { ...profile.circadianOutreachWindow },
    endpointing: {
      endThreshold: profile.endpointing.endThreshold,
      pauseHold: { ...profile.endpointing.pauseHold },
      converged: profile.endpointing.converged,
    },
    callsObserved: profile.callsObserved,
    converged: profile.converged,
    updatedAt: profile.updatedAt,
    canReset: true,
  };
}
