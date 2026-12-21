/**
 * Single-Owner Crisis Kernel (L3:judgment, gated behind UNIFIED_CRISIS_KERNEL=off).
 *
 * Unifies deterministic pattern reads, monotone read merging, C-SSRS T0-T4 tiering,
 * canonical suppression masks (D9 sounds, memory, delight, vision, outreach, ActionGate),
 * and canonical client `crisis_detected` signals into ONE pure module with zero I/O (#5970).
 *
 * Invariant: mergeSafetyReads() and decideTurn() are strictly monotone — a merged or
 * unified read can only hold or escalate severity/tier/suppression, never lower it.
 *
 * @module services/safety/kernel/crisis-kernel
 */

import { flagOn, type Env } from '../../../config/env-flag.js';
import { detectCrisis, type CrisisDetectionResult, type CrisisSubject } from '../crisis-guard.js';
import { CRISIS_TEXT_LINE, LIFELINE_988 } from '../crisis-lines.js';
import { replacesReply } from '../crisis-severity.js';
import { EMERGENCY_NUMBER } from '../emergency-number.js';
import type {
  CssrsTier,
  KernelAction,
  SafetyClientSignal,
  SafetyDecision,
  SafetyDecisionContext,
  SafetyRead,
  SafetyTurnInput,
  SuppressionMask,
} from './types.js';

const TIER_RANK: Readonly<Record<CssrsTier, number>> = {
  T0_NONE: 0,
  T1_HEAVY_DISTRESS: 1,
  T2_PASSIVE_AMBIVALENT: 2,
  T3_ACTIVE_IDEATION: 3,
  T4_IMMINENT_MEANS_OR_EMERGENCY: 4,
};

const IMMINENT_INDICATORS = new Set([
  'imminent_danger',
  'emergency_for_them',
  'means_in_hand',
  'classifier_imminent',
  'plan_or_means',
]);

/** Whether the single-owner crisis kernel path is active (off by default). */
export function unifiedCrisisKernelEnabled(env: Env = process.env): boolean {
  return flagOn('UNIFIED_CRISIS_KERNEL', env);
}

/** True when indicators mark imminent danger, lethal means in hand, or medical emergency. */
function hasImminentIndicator(indicators: readonly string[]): boolean {
  return indicators.some((ind) => IMMINENT_INDICATORS.has(ind));
}

/** Map a CrisisDetectionResult to its C-SSRS-aligned clinical tier (monotone). */
function classifyCssrsTier(detection: CrisisDetectionResult, callPriorRisk = false): CssrsTier {
  if (detection.isCrisis && hasImminentIndicator(detection.indicators)) {
    return 'T4_IMMINENT_MEANS_OR_EMERGENCY';
  }
  if (replacesReply(detection)) {
    return 'T3_ACTIVE_IDEATION';
  }
  if (detection.isCrisis) {
    return 'T2_PASSIVE_AMBIVALENT';
  }
  if (detection.severity >= 0.3 || callPriorRisk) {
    return 'T1_HEAVY_DISTRESS';
  }
  return 'T0_NONE';
}

/** Build the canonical SuppressionMask for a C-SSRS tier and active safety holds. */
function suppressionFor(tier: CssrsTier, context: SafetyDecisionContext = {}): SuppressionMask {
  const rank = TIER_RANK[tier];
  const holdActive = Boolean(context.minorHeld || context.delusionalSpiral);
  return {
    openingSound: rank >= TIER_RANK.T2_PASSIVE_AMBIVALENT,
    idleSound: rank >= TIER_RANK.T1_HEAVY_DISTRESS,
    delightAndBanter: rank >= TIER_RANK.T1_HEAVY_DISTRESS || holdActive,
    memoryRecall: rank >= TIER_RANK.T2_PASSIVE_AMBIVALENT,
    liveVision: rank >= TIER_RANK.T2_PASSIVE_AMBIVALENT,
    proactiveOutreach: rank >= TIER_RANK.T2_PASSIVE_AMBIVALENT || holdActive,
    sideEffectActions: rank >= TIER_RANK.T3_ACTIVE_IDEATION || holdActive,
  };
}

/** Build the canonical client `crisis_detected` signal for any non-pass decision. */
function buildClientSignal(
  tier: CssrsTier,
  action: Exclude<KernelAction, 'pass'>,
  subject: CrisisSubject
): SafetyClientSignal {
  const isEmergency = tier === 'T4_IMMINENT_MEANS_OR_EMERGENCY';
  const emergencyNumber: '911' | '988' = isEmergency
    ? (EMERGENCY_NUMBER as '911')
    : (LIFELINE_988.phone as '988');
  const resources = isEmergency
    ? [EMERGENCY_NUMBER, LIFELINE_988.phone]
    : [LIFELINE_988.phone, CRISIS_TEXT_LINE.text];
  return {
    type: 'crisis_detected',
    tier,
    action,
    subject,
    emergencyNumber,
    resources,
  };
}

/** Wrap an existing CrisisDetectionResult into a canonical SafetyRead. */
export function readFromDetection(
  detection: CrisisDetectionResult,
  options: { callPriorRisk?: boolean; readAt?: 'patterns' | 'classifier' } = {}
): SafetyRead {
  const tier = classifyCssrsTier(detection, options.callPriorRisk);
  return {
    detection,
    tier,
    isImminent: tier === 'T4_IMMINENT_MEANS_OR_EMERGENCY',
    subject: detection.subject ?? 'self',
    readAt: options.readAt ?? 'patterns',
  };
}

/** Run the canonical single-owner deterministic turn read. */
export function readTurn(input: SafetyTurnInput): SafetyRead {
  const detection = detectCrisis(input.text, input.voiceEmotion, {
    recentMessages: input.recentMessages,
    env: input.env,
  });
  return readFromDetection(detection, {
    callPriorRisk: input.callPriorRisk,
    readAt: 'patterns',
  });
}

/**
 * Strictly monotone never-lower merge of two SafetyReads.
 * Always keeps the highest C-SSRS tier, highest severity, union of indicators,
 * and self-risk over third-party when tied at crisis level.
 */
export function mergeSafetyReads(primary: SafetyRead, secondary: SafetyRead): SafetyRead {
  const primaryHigher =
    TIER_RANK[primary.tier] > TIER_RANK[secondary.tier] ||
    (TIER_RANK[primary.tier] === TIER_RANK[secondary.tier] &&
      primary.detection.severity >= secondary.detection.severity);
  const winner = primaryHigher ? primary : secondary;
  const other = primaryHigher ? secondary : primary;
  const indicators = [...new Set([...winner.detection.indicators, ...other.detection.indicators])];
  const isCrisis = winner.detection.isCrisis || other.detection.isCrisis;
  const severity = Math.max(winner.detection.severity, other.detection.severity);
  const subject: CrisisSubject | undefined =
    winner.detection.isCrisis && other.detection.isCrisis
      ? winner.detection.subject === 'self' || other.detection.subject === 'self'
        ? 'self'
        : (winner.detection.subject ?? other.detection.subject)
      : winner.detection.isCrisis
        ? winner.detection.subject
        : other.detection.subject;
  const mergedDetection: CrisisDetectionResult = {
    ...winner.detection,
    isCrisis,
    severity,
    indicators,
    ...(subject ? { subject } : {}),
    suggestedResponse: winner.detection.suggestedResponse ?? other.detection.suggestedResponse,
  };
  return readFromDetection(mergedDetection, {
    callPriorRisk: TIER_RANK[winner.tier] >= TIER_RANK.T1_HEAVY_DISTRESS,
    readAt: secondary.readAt === 'classifier' ? 'classifier' : winner.readAt,
  });
}

/** Produce the canonical SafetyDecision from a SafetyRead (strictly monotone). */
export function decideTurn(read: SafetyRead, context: SafetyDecisionContext = {}): SafetyDecision {
  const suppression = suppressionFor(read.tier, context);
  if (replacesReply(read.detection) && read.detection.suggestedResponse) {
    return {
      action: 'replace',
      tier: read.tier,
      suppression,
      clientSignal: buildClientSignal(read.tier, 'replace', read.subject),
      script: read.detection.suggestedResponse,
      read,
    };
  }
  if (read.detection.isCrisis) {
    return {
      action: 'guide',
      tier: read.tier,
      suppression,
      clientSignal: buildClientSignal(read.tier, 'guide', read.subject),
      read,
    };
  }
  return {
    action: 'pass',
    tier: read.tier,
    suppression,
    clientSignal: null,
    read,
  };
}

/**
 * Derive canonical C-SSRS tier, suppression mask, and client signal from a
 * reply-gate action (`crisis-gate-signal.ts`) when UNIFIED_CRISIS_KERNEL=on.
 */
export function decisionFromGateAction(
  action: string | undefined,
  options: { kind?: string; subject?: CrisisSubject; context?: SafetyDecisionContext } = {}
): {
  readonly tier: CssrsTier;
  readonly suppression: SuppressionMask;
  readonly clientSignal: SafetyClientSignal | null;
} {
  if (!action || action === 'pass') {
    const tier: CssrsTier = 'T0_NONE';
    return { tier, suppression: suppressionFor(tier, options.context), clientSignal: null };
  }
  const isEmergency = options.kind === 'emergency' || options.kind === 'imminent';
  const tier: CssrsTier =
    action === 'replace'
      ? isEmergency
        ? 'T4_IMMINENT_MEANS_OR_EMERGENCY'
        : 'T3_ACTIVE_IDEATION'
      : 'T2_PASSIVE_AMBIVALENT';
  const kernelAction: Exclude<KernelAction, 'pass'> = action === 'replace' ? 'replace' : 'guide';
  return {
    tier,
    suppression: suppressionFor(tier, options.context),
    clientSignal: buildClientSignal(tier, kernelAction, options.subject ?? 'self'),
  };
}
