/**
 * Closed-Loop Sentient Continuity & Epistemic Outcome Calibration Orchestrator.
 * @module services/sentient-loop/closed-loop-orchestrator
 */
import type { Firestore } from '@google-cloud/firestore';
import { flagOn, type Env } from '../../config/env-flag.js';
import {
  firestoreOntologyPredictionStore,
  type CallerReaction,
} from '../../memory/ontology/index.js';
import {
  backgroundHeld,
  type BackgroundHoldReader,
} from '../../utils/minor-care-background-hold.js';
import type { CoachingStyleArm } from '../cognitive-loop/index.js';
import {
  assessAllianceRupture,
  evaluateEpistemicAntiSycophancy,
  type AllianceTurnSignal,
  type EpistemicCheckInput,
} from '../epistemic-repair/index.js';
import { evaluateHumanAgency, type HumanAgencySignals } from '../mccl-agency/index.js';
import { analyzeProsodyIncongruence, type ProsodyAffectInput } from '../prosody-affect/index.js';
import { holdsContentBack, readRecentCrisis } from '../safety/index.js';
import {
  calibrateByDomain,
  computeDomainCalibration,
  normalizeDomainKey,
  resolveRealizedScore,
  shrinkConfidence,
  type CalibratablePrediction,
  type DomainCalibrationMetrics,
  type EpistemicPosture,
} from './brier-calibration.js';

type StyleWeights = Record<CoachingStyleArm, number>;
interface TurnSignals {
  readonly ruptureRepairActive: boolean;
  readonly sycophancyBlocked: boolean;
  readonly agencyFramingElevated: boolean;
}
interface SentientSnapshot {
  readonly schemaVersion: 1;
  readonly updatedAtIso: string;
  readonly totalOutcomes: number;
  readonly overall: DomainCalibrationMetrics;
  readonly domains: Record<string, DomainCalibrationMetrics>;
  readonly styleWeights: StyleWeights;
  readonly downweightedArms: readonly CoachingStyleArm[];
  readonly dependencyDriftDetected: boolean;
}
interface SentientTurnInput {
  readonly safetyHold: boolean;
  readonly domain?: string;
  readonly rawConfidence?: number;
  readonly calibrationSnapshot?: SentientSnapshot | null;
  readonly epistemicCheck?: EpistemicCheckInput;
  readonly allianceSignal?: AllianceTurnSignal;
  readonly prosody?: ProsodyAffectInput;
  readonly agencySignals?: HumanAgencySignals;
  readonly userId?: string;
  readonly db?: Pick<FirebaseFirestore.Firestore, 'collection'> | null;
  readonly backgroundHoldReader?: BackgroundHoldReader;
  readonly now?: Date;
  readonly env?: Env;
}
type TurnResult =
  | {
      readonly suppressed: true;
      readonly reason: 'crisis_or_minor_hold';
      readonly directive: null;
      readonly estimatedTokens: 0;
    }
  | (TurnSignals & {
      readonly suppressed: false;
      readonly reason: null;
      readonly directive: string;
      readonly estimatedTokens: number;
      readonly domain: string;
      readonly epistemicPosture: EpistemicPosture;
      readonly effectiveConfidence: number;
      readonly selectedStyleArm: CoachingStyleArm;
      readonly downweightedArms: readonly CoachingStyleArm[];
    });

const BASE_W: StyleWeights = {
  socratic_question: 1,
  direct_reframe: 1,
  micro_action: 1,
  warm_validation: 1,
  intentional_silence: 0.9,
};
const ARMS = Object.keys(BASE_W) as CoachingStyleArm[];
const RX_UPLIFT: Record<CallerReaction, number> = {
  helpful: 0.6,
  neutral: 0,
  unhelpful: -0.5,
  too_much: -0.7,
};
const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;
const round4 = (v: number): number => (Number.isFinite(v) ? Number(v.toFixed(4)) + 0 : 0);

async function isSafetySuppressed(input: SentientTurnInput): Promise<boolean> {
  if (input.safetyHold || input.prosody?.safetyHold || input.agencySignals?.safetyHold) return true;
  const uid = input.userId?.trim();
  if (!uid || !input.db) return true;
  try {
    const h = backgroundHeld(uid, input.backgroundHoldReader);
    const c = readRecentCrisis(input.db, uid, {
      mode: 'holdsContent',
      now: input.now ?? new Date(),
    }).then(holdsContentBack);
    return (await Promise.all([h, c])).some(Boolean);
  } catch {
    return true;
  }
}

function mergeAlliance(
  ex: AllianceTurnSignal | undefined,
  p: ReturnType<typeof analyzeProsodyIncongruence> | null
): AllianceTurnSignal | null {
  if (!p || (!p.maskingDetected && p.incongruenceScore < 0.45)) return ex ?? null;
  const base = ex ?? {
    replyLengthRatio: 1,
    recentBargeIns: 0,
    curtPolitenessScore: 0,
    ignoredSuggestions: 0,
    warmthDelta: 0,
  };
  const inc = p.incongruenceScore;
  return {
    ...base,
    replyLengthRatio: Math.min(base.replyLengthRatio, p.maskingDetected ? 0.35 : 0.65),
    curtPolitenessScore: Math.max(base.curtPolitenessScore, Math.max(0.6, inc)),
    warmthDelta: Math.min(base.warmthDelta, -clamp(inc, 0, 1)),
  };
}

function evaluateSignals(input: SentientTurnInput, domain: string): TurnSignals {
  const prosody = input.prosody ? analyzeProsodyIncongruence(input.prosody) : null;
  const alliance = mergeAlliance(input.allianceSignal, prosody);
  const agency = input.agencySignals ? evaluateHumanAgency(input.agencySignals) : null;
  const ep = input.epistemicCheck
    ? evaluateEpistemicAntiSycophancy({
        ...input.epistemicCheck,
        domainLabel: input.epistemicCheck.domainLabel ?? domain,
      })
    : null;
  return {
    ruptureRepairActive: Boolean(
      (alliance && assessAllianceRupture(alliance).ruptureDetected) || prosody?.maskingDetected
    ),
    sycophancyBlocked: ep?.sycophancyBlocked === true,
    agencyFramingElevated:
      Boolean(agency && (agency.dependencyRisk >= 0.4 || agency.shouldEncourageHumanConnection)) ||
      input.calibrationSnapshot?.dependencyDriftDetected === true,
  };
}

function buildDirective(
  m: DomainCalibrationMetrics,
  s: TurnSignals,
  arm: CoachingStyleArm,
  down: readonly CoachingStyleArm[]
): { directive: string; estimatedTokens: number } {
  const cap = Math.round(m.confidenceCap * 100);
  const posture =
    m.epistemicPosture === 'humble_inquiry'
      ? `Humility (${m.domain}, cap ${cap}%): past overconfidence—ask first.`
      : m.evidenceStatus === 'insufficient_evidence'
        ? `Tentative (${m.domain}, cap ${cap}%): sparse history—hold lightly.`
        : '';
  const avoid = down[0] ? ` Avoid ${down[0].replace(/_/g, ' ')}.` : '';
  const segs = [
    s.ruptureRepairActive
      ? 'Repair alliance: pause advice, own friction lightly, ask what matters now.'
      : '',
    s.sycophancyBlocked
      ? 'Anti-sycophancy: do not validate blind spots; offer one gentle counterfactual.'
      : '',
    posture,
    !s.ruptureRepairActive ? `Style: ${arm.replace(/_/g, ' ')}.${avoid}` : '',
    s.agencyFramingElevated
      ? 'Agency: reflect choices back to the user and favor offline autonomy over reassurance.'
      : 'Agency: keep decision ownership with the user.',
  ].filter(Boolean);
  const words = `[SENTIENT_SUFFIX] ${segs.join(' ')}`.split(/\s+/).filter(Boolean).slice(0, 56);
  return {
    directive: words.join(' '),
    estimatedTokens: Math.min(80, Math.ceil(words.length * 1.3)),
  };
}

/** Builds a <= 80 token KV-cache-safe suffix directive; returns null when off, fails closed on hold. */
export async function buildSentientTurnDirective(
  input: SentientTurnInput
): Promise<TurnResult | null> {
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
  const m = input.calibrationSnapshot?.domains[domain] ?? computeDomainCalibration([], { domain });
  const signals = evaluateSignals(input, domain);
  const w = input.calibrationSnapshot?.styleWeights ?? BASE_W;
  const down = input.calibrationSnapshot?.downweightedArms ?? [];
  const arm: CoachingStyleArm = signals.ruptureRepairActive
    ? w.warm_validation > w.intentional_silence + 0.1
      ? 'warm_validation'
      : 'intentional_silence'
    : ARMS.filter((a) => a !== 'intentional_silence').reduce((b, a) => (w[a] > w[b] ? a : b));
  return {
    suppressed: false,
    reason: null,
    ...buildDirective(m, signals, arm, down),
    domain,
    epistemicPosture: m.epistemicPosture,
    effectiveConfidence: shrinkConfidence(input.rawConfidence ?? 0.75, m),
    selectedStyleArm: arm,
    downweightedArms: down,
    ...signals,
  };
}

function collectStats(
  preds: readonly CalibratablePrediction[]
): Map<CoachingStyleArm, [number, number, number]> {
  const stats = new Map<CoachingStyleArm, [number, number, number]>();
  for (const pred of preds) {
    const hint = (pred.intervention?.framingHint ?? '').toLowerCase();
    const arm =
      pred.styleArm && pred.styleArm in BASE_W
        ? pred.styleArm
        : (ARMS.find((a) => hint.includes(a) || hint.includes(a.replace(/_/g, ' '))) ?? null);
    const y = resolveRealizedScore(pred);
    if (!arm || y === null) continue;
    const rx = pred.outcome?.callerReaction;
    const u = rx ? RX_UPLIFT[rx] : (y - 0.5) * 1.2;
    const d = typeof pred.dependencyDrift === 'number' ? clamp(pred.dependencyDrift, 0, 1) : 0;
    const [n, su, sd] = stats.get(arm) ?? [0, 0, 0];
    stats.set(arm, [n + 1, su + u, sd + d]);
  }
  return stats;
}

/** Pure nightly outcome calibrator over canonical `OntologyPrediction` records. */
export function calibrateUserOutcomePolicy(
  predictions: readonly CalibratablePrediction[],
  opts: {
    priorSnapshot?: SentientSnapshot | null;
    nowIso?: string;
    minSamples?: number;
    maxWindowSize?: number;
  } = {}
): SentientSnapshot {
  const w: StyleWeights = { ...(opts.priorSnapshot?.styleWeights ?? BASE_W) };
  let dependencyDriftDetected = false;
  for (const [arm, [n, su, sd]] of collectStats(predictions).entries()) {
    const u = su / n;
    const d = sd / n;
    if (d >= 0.35) dependencyDriftDetected = true;
    const adj = (u < 0 ? 0.45 * u : 0.2 * u) - (d > 0.2 ? 0.4 * (d - 0.2) : 0);
    w[arm] = round4(clamp(w[arm] + adj, 0.1, 1.5));
  }
  const overall = computeDomainCalibration(predictions, { domain: 'overall', ...opts });
  const downweightedArms = ARMS.filter((a) => a !== 'intentional_silence' && w[a] < 0.85).sort(
    (a, b) => w[a] - w[b]
  );
  return {
    schemaVersion: 1,
    updatedAtIso: opts.nowIso ?? new Date().toISOString(),
    totalOutcomes: overall.sampleCount,
    overall,
    domains: calibrateByDomain(predictions, opts),
    styleWeights: w,
    downweightedArms,
    dependencyDriftDetected,
  };
}

/** Loads resolved `OntologyPrediction`s from Firestore (`bogle_users/{uid}/ontology_predictions`). */
export async function loadUserOntologyPredictions(
  db: Firestore | null,
  userId: string
): Promise<readonly CalibratablePrediction[]> {
  if (!db) return [];
  try {
    return await firestoreOntologyPredictionStore(db).listByUser(userId, { limit: 200 });
  } catch {
    return [];
  }
}
