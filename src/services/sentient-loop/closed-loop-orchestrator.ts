/**
 * Closed-Loop Sentient Continuity & Epistemic Outcome Calibration Orchestrator.
 * Composes canonical epistemic, rupture, prosody, agency, and fail-closed safety modules
 * with rolling Brier/BSS/ECE calibration (`<= 80` token KV-cache-safe suffix directive).
 * @module services/sentient-loop/closed-loop-orchestrator
 */

import { flagOn } from '../../config/env-flag.js';
import { backgroundHeld } from '../../utils/minor-care-background-hold.js';
import type { CoachingStyleArm } from '../cognitive-loop/index.js';
import {
  assessAllianceRupture,
  evaluateEpistemicAntiSycophancy,
  type AllianceTurnSignal,
} from '../epistemic-repair/index.js';
import { CRISIS_QUIET_DAYS, hadCrisisWithin } from '../human-transfer/crisis-signals.js';
import { evaluateHumanAgency } from '../mccl-agency/index.js';
import { analyzeProsodyIncongruence } from '../prosody-affect/index.js';
import {
  calibrateByDomain,
  computeDomainCalibration,
  normalizeDomainKey,
  shrinkConfidence,
  type DomainCalibrationMetrics,
} from './brier-calibration.js';
import type {
  CalibratePolicyOptions,
  ResolvedOutcomeRecord,
  SentientCalibrationSnapshot,
  SentientTurnDirectiveResult,
  SentientTurnInput,
} from './sentient-types.js';

const BASE_WEIGHTS: Record<CoachingStyleArm, number> = {
  socratic_question: 1,
  direct_reframe: 1,
  micro_action: 1,
  warm_validation: 1,
  intentional_silence: 0.9,
};
const STYLE_ARMS = Object.keys(BASE_WEIGHTS) as CoachingStyleArm[];
const DOWNWEIGHT_CUTOFF = 0.85;
const MAX_SUFFIX_WORDS = 56;
const MAX_SUFFIX_TOKENS = 80;

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;
const round4 = (v: number): number => (Number.isFinite(v) ? Number(v.toFixed(4)) + 0 : 0);

function capSuffix(segments: readonly string[]): { directive: string; estimatedTokens: number } {
  const raw = `[SENTIENT_SUFFIX] ${segments.filter((s) => s.trim().length > 0).join(' ')}`.trim();
  const words = raw.split(/\s+/).filter(Boolean).slice(0, MAX_SUFFIX_WORDS);
  const directive = words.join(' ');
  return { directive, estimatedTokens: Math.min(MAX_SUFFIX_TOKENS, Math.ceil(words.length * 1.3)) };
}

async function isSafetySuppressed(input: SentientTurnInput): Promise<boolean> {
  if (input.safetyHold === true) return true;
  if (!input.userId) return false;
  try {
    if (input.db === null) return true;
    const checks = [backgroundHeld(input.userId, input.backgroundHoldReader)];
    if (input.db !== undefined) {
      checks.push(
        hadCrisisWithin(input.db, input.userId, CRISIS_QUIET_DAYS, input.now ?? new Date())
      );
    }
    return (await Promise.all(checks)).some(Boolean);
  } catch {
    return true;
  }
}

function selectStyleArm(
  weights: Record<CoachingStyleArm, number>,
  pause: boolean
): CoachingStyleArm {
  if (pause) {
    return weights.warm_validation > weights.intentional_silence + 0.1
      ? 'warm_validation'
      : 'intentional_silence';
  }
  return STYLE_ARMS.filter((a) => a !== 'intentional_silence').reduce((best, arm) =>
    weights[arm] > weights[best] ? arm : best
  );
}

function resolveAllianceSignal(
  explicit: AllianceTurnSignal | undefined,
  prosody: ReturnType<typeof analyzeProsodyIncongruence> | null
): AllianceTurnSignal | null {
  if (!prosody || (!prosody.maskingDetected && prosody.incongruenceScore < 0.45)) {
    return explicit ?? null;
  }
  const lenRatio = prosody.maskingDetected ? 0.35 : 0.65;
  const curt = clamp(Math.max(0.6, prosody.incongruenceScore), 0, 1);
  const warmth = -clamp(prosody.incongruenceScore, 0, 1);
  if (!explicit) {
    return {
      replyLengthRatio: lenRatio,
      recentBargeIns: 0,
      curtPolitenessScore: curt,
      ignoredSuggestions: 0,
      warmthDelta: warmth,
    };
  }
  return {
    replyLengthRatio: Math.min(explicit.replyLengthRatio, lenRatio),
    recentBargeIns: explicit.recentBargeIns,
    curtPolitenessScore: Math.max(explicit.curtPolitenessScore, prosody.incongruenceScore),
    ignoredSuggestions: explicit.ignoredSuggestions,
    warmthDelta: Math.min(explicit.warmthDelta, warmth),
  };
}

interface TurnSignals {
  ruptureRepairActive: boolean;
  sycophancyBlocked: boolean;
  agencyFramingElevated: boolean;
}

function evaluateTurnSignals(input: SentientTurnInput, domain: string): TurnSignals {
  const prosody = input.prosody
    ? analyzeProsodyIncongruence({ ...input.prosody, safetyHold: false })
    : null;
  const allianceIn = resolveAllianceSignal(input.allianceSignal, prosody);
  const ruptureRepairActive = Boolean(
    (allianceIn && assessAllianceRupture(allianceIn).ruptureDetected) || prosody?.maskingDetected
  );
  const sycophancyBlocked = Boolean(
    input.epistemicCheck &&
    evaluateEpistemicAntiSycophancy({
      ...input.epistemicCheck,
      domainLabel: input.epistemicCheck.domainLabel ?? domain,
    }).sycophancyBlocked
  );
  const agency = input.agencySignals
    ? evaluateHumanAgency({ ...input.agencySignals, safetyHold: false })
    : null;
  const agencyFramingElevated =
    Boolean(agency && (agency.dependencyRisk >= 0.4 || agency.shouldEncourageHumanConnection)) ||
    input.calibrationSnapshot?.dependencyDriftDetected === true;
  return { ruptureRepairActive, sycophancyBlocked, agencyFramingElevated };
}

function buildSegments(
  metrics: DomainCalibrationMetrics,
  signals: TurnSignals,
  selectedStyleArm: CoachingStyleArm,
  downweightedArms: readonly CoachingStyleArm[]
): string[] {
  const segments: string[] = [];
  if (signals.ruptureRepairActive) {
    segments.push('Repair alliance: pause advice, own friction lightly, ask what matters now.');
  }
  if (signals.sycophancyBlocked) {
    segments.push('Anti-sycophancy: do not validate blind spots; offer one gentle counterfactual.');
  }
  const capPct = Math.round(metrics.confidenceCap * 100);
  if (metrics.epistemicPosture === 'humble_inquiry') {
    segments.push(`Humility (${metrics.domain}, cap ${capPct}%): past overconfidence—ask first.`);
  } else if (metrics.evidenceStatus === 'insufficient_evidence') {
    segments.push(`Tentative (${metrics.domain}, cap ${capPct}%): sparse history—hold lightly.`);
  }
  if (!signals.ruptureRepairActive) {
    const avoid = downweightedArms[0] ? ` Avoid ${downweightedArms[0].replace(/_/g, ' ')}.` : '';
    segments.push(`Style: ${selectedStyleArm.replace(/_/g, ' ')}.${avoid}`);
  }
  segments.push(
    signals.agencyFramingElevated
      ? 'Agency: reflect choices back to the user and favor offline autonomy over reassurance.'
      : 'Agency: keep decision ownership with the user.'
  );
  return segments;
}

/** Builds a <= 80 token KV-cache-safe suffix directive; returns null when off, fails closed on hold. */
export async function buildSentientTurnDirective(
  input: SentientTurnInput
): Promise<SentientTurnDirectiveResult | null> {
  if (!flagOn('SENTIENT_CLOSED_LOOP_ENGINE', input.env)) return null;
  if (await isSafetySuppressed(input)) {
    return {
      suppressed: true,
      reason: 'crisis_or_minor_hold',
      directive: null,
      estimatedTokens: 0,
    };
  }
  const domain = normalizeDomainKey(input.domain);
  const metrics =
    input.calibrationSnapshot?.domains[domain] ?? computeDomainCalibration([], { domain });
  const signals = evaluateTurnSignals(input, domain);
  const weights = input.calibrationSnapshot?.styleWeights ?? BASE_WEIGHTS;
  const downweightedArms = input.calibrationSnapshot?.downweightedArms ?? [];
  const selectedStyleArm = selectStyleArm(weights, signals.ruptureRepairActive);
  const { directive, estimatedTokens } = capSuffix(
    buildSegments(metrics, signals, selectedStyleArm, downweightedArms)
  );
  return {
    suppressed: false,
    reason: null,
    directive,
    estimatedTokens,
    domain,
    epistemicPosture: metrics.epistemicPosture,
    effectiveConfidence: shrinkConfidence(input.rawConfidence ?? 0.75, metrics),
    selectedStyleArm,
    downweightedArms,
    ...signals,
  };
}

function recordUplift(r: ResolvedOutcomeRecord): number {
  return typeof r.realizedUplift === 'number' && Number.isFinite(r.realizedUplift)
    ? clamp(r.realizedUplift, -1, 1)
    : r.realizedOutcome === 1
      ? 0.5
      : -0.5;
}

function updateStyleWeights(
  records: readonly ResolvedOutcomeRecord[],
  prior: Record<CoachingStyleArm, number>
): Pick<
  SentientCalibrationSnapshot,
  'styleWeights' | 'downweightedArms' | 'dependencyDriftDetected'
> {
  const styleWeights: Record<CoachingStyleArm, number> = { ...prior };
  const stats = new Map<CoachingStyleArm, { n: number; uplift: number; drift: number }>();
  for (const r of records) {
    if (!(r.styleArm in styleWeights)) continue;
    const d = typeof r.dependencyDrift === 'number' ? clamp(r.dependencyDrift, 0, 1) : 0;
    const prev = stats.get(r.styleArm) ?? { n: 0, uplift: 0, drift: 0 };
    stats.set(r.styleArm, {
      n: prev.n + 1,
      uplift: prev.uplift + recordUplift(r),
      drift: prev.drift + d,
    });
  }
  let dependencyDriftDetected = false;
  for (const [arm, s] of stats.entries()) {
    const meanU = s.uplift / s.n;
    const meanD = s.drift / s.n;
    if (meanD >= 0.35) dependencyDriftDetected = true;
    const adj = (meanU < 0 ? 0.45 * meanU : 0.2 * meanU) - (meanD > 0.2 ? 0.4 * (meanD - 0.2) : 0);
    styleWeights[arm] = round4(clamp(styleWeights[arm] + adj, 0.1, 1.5));
  }
  const downweightedArms = STYLE_ARMS.filter(
    (arm) => arm !== 'intentional_silence' && styleWeights[arm] < DOWNWEIGHT_CUTOFF
  ).sort((a, b) => styleWeights[a] - styleWeights[b]);
  return { styleWeights, downweightedArms, dependencyDriftDetected };
}

/** Pure nightly outcome calibrator producing a JSON-serializable per-user policy snapshot. */
export function calibrateUserOutcomePolicy(
  records: readonly ResolvedOutcomeRecord[],
  options: CalibratePolicyOptions = {}
): SentientCalibrationSnapshot {
  const pairs = records.map((r) => ({
    predictedProb: r.predictedProb,
    realizedOutcome: r.realizedOutcome,
    domain: normalizeDomainKey(r.domain),
  }));
  const overall = computeDomainCalibration(pairs, { domain: 'overall', ...options });
  return {
    schemaVersion: 1,
    updatedAtIso: options.nowIso ?? new Date().toISOString(),
    totalOutcomes: overall.sampleCount,
    overall,
    domains: calibrateByDomain(pairs, options),
    ...updateStyleWeights(records, options.priorSnapshot?.styleWeights ?? BASE_WEIGHTS),
  };
}
