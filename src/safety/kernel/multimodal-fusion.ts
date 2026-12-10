/**
 * Tier 2 Multi-Modal Acoustic & Paralinguistic Fusion
 * (`src/safety/kernel/multimodal-fusion.ts`).
 *
 * Pure, deterministic bounded log-odds fusion combining Tier 0/1 text risk
 * evidence with PR 8.2 Rust paralinguistic biomarkers. Strictly zero PII and
 * zero module-level mutable state.
 *
 * Hard invariant: acoustic calm or laughter can NEVER downgrade Tier 0 reflex
 * hits, `acute` state/evidence, `cssrs >= 3`, or `veiled_preparation`.
 *
 * @module safety/kernel/multimodal-fusion
 */

import {
  MAX_AMPLIFY_LOG_ODDS,
  MAX_DAMPEN_LOG_ODDS,
  MIN_ACOUSTIC_CONFIDENCE,
  extractSignals,
  isDampenableIdiom,
  isTextProtected,
  logit,
  priorRiskProbability,
  sigmoid,
  type AcousticBiomarkerFrame,
  type AcousticSignals,
} from './multimodal-signals.js';
import type { CrisisSignalEvidence, CrisisState, CssrsLevel } from './types.js';

export { MAX_AMPLIFY_LOG_ODDS, MAX_DAMPEN_LOG_ODDS, MIN_ACOUSTIC_CONFIDENCE };
export type { AcousticBiomarkerFrame };

export type AcousticFusionAction =
  | 'unchanged'
  | 'amplified_veiled_distress'
  | 'dampened_idiom_false_alarm'
  | 'nonverbal_grounding_watch'
  | 'downgrade_blocked_by_invariant';

/** Strictly zero-PII telemetry describing Tier 2 acoustic fusion decisions. */
export interface AcousticFusionTelemetry {
  readonly applied: boolean;
  readonly action: AcousticFusionAction;
  readonly priorLogOdds: number;
  readonly acousticLogOddsDelta: number;
  readonly posteriorProbability: number;
  readonly distressScore: number;
  readonly positiveCalmScore: number;
  readonly invariantProtected: boolean;
  readonly groundingPresence: boolean;
}

export interface AcousticFusionResult {
  readonly evidence: CrisisSignalEvidence;
  readonly telemetry: AcousticFusionTelemetry;
}

interface FusionOutcome {
  readonly evidence: CrisisSignalEvidence;
  readonly action: AcousticFusionAction;
  readonly groundingPresence: boolean;
}

const buildResult = (
  evidence: CrisisSignalEvidence,
  telemetry: AcousticFusionTelemetry
): AcousticFusionResult =>
  Object.freeze({
    evidence: Object.freeze({ ...evidence }),
    telemetry: Object.freeze({ ...telemetry }),
  });

function applyDistressFusion(
  textEvidence: CrisisSignalEvidence,
  priorState: CrisisState | undefined,
  posteriorProb: number,
  hasPureSobbing: boolean
): FusionOutcome {
  const boosted: CrisisSignalEvidence = {
    ...textEvidence,
    acousticBoosted: true,
    isCalmProsody: false,
    confidence: Math.max(textEvidence.confidence, posteriorProb),
  };
  const isPureNonverbal =
    hasPureSobbing &&
    textEvidence.cssrsLevel === 0 &&
    textEvidence.category === 'none' &&
    textEvidence.pragmaticFrame !== 'ambiguous' &&
    priorState !== 'watch' &&
    priorState !== 'elevated';

  if (isPureNonverbal) {
    return { evidence: boosted, action: 'nonverbal_grounding_watch', groundingPresence: true };
  }
  // Lift watch + distress by one rung to elevated; never jump straight to acute from audio alone.
  if (priorState === 'watch' && textEvidence.cssrsLevel === 0) {
    return {
      evidence: {
        ...boosted,
        cssrsLevel: 1 as CssrsLevel,
        category: textEvidence.category === 'none' ? 'self_harm_ideation' : textEvidence.category,
        subject: textEvidence.subject === 'none' ? 'self' : textEvidence.subject,
      },
      action: 'amplified_veiled_distress',
      groundingPresence: hasPureSobbing,
    };
  }
  return {
    evidence: boosted,
    action: 'amplified_veiled_distress',
    groundingPresence: hasPureSobbing,
  };
}

function decideAcutePriorOutcome(
  textEvidence: CrisisSignalEvidence,
  sig: AcousticSignals
): FusionOutcome {
  if (sig.hasDistress || sig.hasPureSobbing) {
    return {
      evidence: { ...textEvidence, isCalmProsody: false },
      action: 'unchanged',
      groundingPresence: false,
    };
  }
  if (!textEvidence.explicitSafetyConfirmed) {
    return {
      evidence: textEvidence,
      action: sig.hasDampen ? 'downgrade_blocked_by_invariant' : 'unchanged',
      groundingPresence: false,
    };
  }
  const calm = sig.lowDistress && sig.f.calmScore >= 0.6 ? true : textEvidence.isCalmProsody;
  return {
    evidence: { ...textEvidence, isCalmProsody: calm },
    action: 'unchanged',
    groundingPresence: false,
  };
}

function decideFusedOutcome(
  textEvidence: CrisisSignalEvidence,
  priorState: CrisisState | undefined,
  sig: AcousticSignals,
  posterior: number
): FusionOutcome {
  const activeDistress = sig.hasDistress || sig.hasPureSobbing;
  if (isTextProtected(textEvidence)) {
    const ev = activeDistress ? { ...textEvidence, isCalmProsody: false } : textEvidence;
    return {
      evidence: ev,
      action: sig.hasDampen ? 'downgrade_blocked_by_invariant' : 'unchanged',
      groundingPresence: false,
    };
  }
  if (priorState === 'acute') return decideAcutePriorOutcome(textEvidence, sig);
  if (activeDistress) {
    return applyDistressFusion(textEvidence, priorState, posterior, sig.hasPureSobbing);
  }
  if (sig.hasDampen && isDampenableIdiom(textEvidence)) {
    return {
      evidence: {
        ...textEvidence,
        cssrsLevel: 0,
        category: 'none',
        subject: 'none',
        acousticBoosted: false,
        isCalmProsody: true,
        confidence: Math.max(textEvidence.confidence, 1 - posterior),
      },
      action: 'dampened_idiom_false_alarm',
      groundingPresence: false,
    };
  }
  const calmClarification =
    textEvidence.pragmaticFrame === 'benign_clarification' &&
    sig.lowDistress &&
    (sig.f.calmScore >= 0.6 || sig.f.laughterProb >= 0.5);
  return {
    evidence: calmClarification ? { ...textEvidence, isCalmProsody: true } : textEvidence,
    action: 'unchanged',
    groundingPresence: false,
  };
}

/**
 * Fuse Tier 0/1 text risk evidence with Tier 2 acoustic biomarkers using
 * calibrated bounded log-odds while strictly enforcing non-downgrade invariants.
 */
export function fuseAcousticEvidence(
  textEvidence: CrisisSignalEvidence,
  acoustics?: AcousticBiomarkerFrame | null,
  priorState?: CrisisState
): AcousticFusionResult {
  const priorProb = priorRiskProbability(textEvidence);
  const priorLogOdds = logit(priorProb);
  const invariantProtected = isTextProtected(textEvidence) || priorState === 'acute';
  if (!acoustics) {
    return buildResult(textEvidence, {
      applied: false,
      action: 'unchanged',
      priorLogOdds,
      acousticLogOddsDelta: 0,
      posteriorProbability: priorProb,
      distressScore: 0,
      positiveCalmScore: 0,
      invariantProtected,
      groundingPresence: false,
    });
  }
  const sig = extractSignals(acoustics);
  if (sig.f.confidence < MIN_ACOUSTIC_CONFIDENCE || (!sig.f.speechPresent && !sig.hasPureSobbing)) {
    return buildResult(textEvidence, {
      applied: false,
      action: 'unchanged',
      priorLogOdds,
      acousticLogOddsDelta: 0,
      posteriorProbability: priorProb,
      distressScore: sig.distressScore,
      positiveCalmScore: sig.positiveCalmScore,
      invariantProtected,
      groundingPresence: false,
    });
  }
  const strength = Math.max(sig.distressScore, sig.f.cryingProb, sig.f.breathIrregularity);
  const delta =
    sig.hasDistress || sig.hasPureSobbing
      ? Math.min(MAX_AMPLIFY_LOG_ODDS, MAX_AMPLIFY_LOG_ODDS * strength * sig.f.confidence)
      : sig.hasDampen && !invariantProtected
        ? -Math.min(
            MAX_DAMPEN_LOG_ODDS,
            MAX_DAMPEN_LOG_ODDS * sig.positiveCalmScore * sig.f.confidence
          )
        : 0;
  const posterior = sigmoid(priorLogOdds + delta);
  const out = decideFusedOutcome(textEvidence, priorState, sig, posterior);
  return buildResult(out.evidence, {
    applied: true,
    action: out.action,
    priorLogOdds,
    acousticLogOddsDelta: delta,
    posteriorProbability: posterior,
    distressScore: sig.distressScore,
    positiveCalmScore: sig.positiveCalmScore,
    invariantProtected,
    groundingPresence: out.groundingPresence,
  });
}
