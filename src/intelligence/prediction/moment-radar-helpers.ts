/**
 * Pure prediction builder, W2 domain-owning persona router, & classification helpers
 * for Moment Radar.
 *
 * @module intelligence/prediction/moment-radar-helpers
 */

import { createHash } from 'node:crypto';
import { calibrateProbability, clampProbability } from './outcome-calibrator.js';
import {
  PREDICTION_SCHEMA_VERSION,
  type PlattParameters,
  type PredictionBelief,
  type PredictionDomain,
  type PredictionSensitivityTier,
  type PredictionWindow,
  type RadarInterventionChannel,
  type RadarPersonaId,
  type RadarPredictionHorizon,
  type RadarPredictionKind,
  type RadarPredictionRecord,
} from './types.js';

export const DAY_MS = 86_400_000;

export const RISK_PREDICATES: ReadonlySet<string> = new Set([
  'causes',
  'triggers',
  'blocks',
  'conflicts_with',
  'worsens',
  'stressed_by',
  'strains',
]);

export const OPPORTUNITY_PREDICATES: ReadonlySet<string> = new Set([
  'supports',
  'helps',
  'amplifies',
  'enables',
  'aligned_with',
  'committed_to',
  'energizes',
]);

export const FORWARD_PREDICTION_PREDICATES: ReadonlySet<string> = new Set([
  'precedes',
  'follows',
  'correlates_with',
  'repeats_with',
  'working_on',
  'owns',
  'habits_with',
]);

const DOMAIN_OWNER_PERSONA: Readonly<Record<PredictionDomain, RadarPersonaId>> = {
  work: 'alex-chen',
  health: 'maya-santos',
  practice: 'maya-santos',
  dates: 'jordan-taylor',
  money: 'peter-john',
  people: 'ferni',
  general: 'ferni',
};

/** Deterministic W2 domain-to-persona routing (spec §5.2.3). */
export function domainOwnerPersona(domain: PredictionDomain): RadarPersonaId {
  return DOMAIN_OWNER_PERSONA[domain];
}

const SENSITIVITY_RANK: Readonly<Record<PredictionSensitivityTier, number>> = {
  ordinary: 0,
  private_sensitive: 1,
  let_them_lead: 2,
  minor_held: 3,
  crisis_locked: 4,
};

const clipText = (text: string, max: number): string => {
  const clean = text.trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1)}…`;
};

const unique = (items: readonly string[]): readonly string[] => [...new Set(items.filter(Boolean))];

export function maxSensitivity(
  tiers: readonly PredictionSensitivityTier[]
): PredictionSensitivityTier {
  let best: PredictionSensitivityTier = 'ordinary';
  for (const tier of tiers) {
    if (SENSITIVITY_RANK[tier] > SENSITIVITY_RANK[best]) best = tier;
  }
  return best;
}

function deriveRadarPredictionId(
  userId: string,
  kind: RadarPredictionKind,
  sourceKey: string
): string {
  const digest = createHash('sha256')
    .update(`${userId}\0${kind}\0${sourceKey}`)
    .digest('hex')
    .slice(0, 16);
  return `pred_${digest}`;
}

export function isTemporalActive(
  temporal: {
    readonly validTo: string | null;
    readonly supersededAt?: string | null;
    readonly invalidatedAt?: string | null;
  },
  nowMs: number
): boolean {
  if (temporal.supersededAt != null || temporal.invalidatedAt != null) return false;
  if (temporal.validTo !== null) {
    const validToMs = Date.parse(temporal.validTo);
    if (!Number.isNaN(validToMs) && validToMs <= nowMs) return false;
  }
  return true;
}

function horizonForWindow(nowMs: number, endMs: number): RadarPredictionHorizon {
  const deltaDays = Math.max(0, (endMs - nowMs) / DAY_MS);
  if (deltaDays <= 1) return 'immediate';
  if (deltaDays <= 7) return 'near_term';
  if (deltaDays <= 30) return 'medium_term';
  return 'long_arc';
}

function channelForKind(
  kind: RadarPredictionKind,
  sensitivity: PredictionSensitivityTier
): RadarInterventionChannel {
  if (sensitivity !== 'ordinary') return 'in_call_when_relevant';
  if (kind === 'Anticipation') return 'proactive_push';
  if (kind === 'Risk') return 'in_call_opener';
  if (kind === 'Opportunity') return 'morning_brief';
  return 'in_call_when_relevant';
}

export interface BuildPredictionParams {
  readonly userId: string;
  readonly nowIso: string;
  readonly nowMs: number;
  readonly kind: RadarPredictionKind;
  readonly sourceKey: string;
  readonly summary: string;
  readonly rationale: string;
  readonly targetEntityIds: readonly string[];
  readonly targetHyperedgeIds: readonly string[];
  readonly evidenceClaimIds: readonly string[];
  readonly causalEdgeIds: readonly string[];
  readonly rawConfidence: number;
  readonly belief: PredictionBelief;
  readonly targetWindow: PredictionWindow;
  readonly domain: PredictionDomain;
  readonly sensitivity: PredictionSensitivityTier;
  readonly ownerPersonaId: RadarPersonaId;
  readonly dreamRunId: string | null;
  readonly platt?: PlattParameters;
}

export function buildRadarPrediction(p: BuildPredictionParams): RadarPredictionRecord {
  const confidence = calibrateProbability(p.rawConfidence, p.platt);
  const startMs = Date.parse(p.targetWindow.startAt);
  const endMs = Math.max(startMs, Date.parse(p.targetWindow.endAt));
  const targetWindow: PredictionWindow = {
    startAt: new Date(startMs).toISOString(),
    endAt: new Date(endMs).toISOString(),
  };
  const horizon = horizonForWindow(p.nowMs, endMs);
  const urgency = clampProbability(
    horizon === 'immediate' ? 0.85 : horizon === 'near_term' ? 0.65 : 0.4
  );

  return {
    v: PREDICTION_SCHEMA_VERSION,
    id: deriveRadarPredictionId(p.userId, p.kind, p.sourceKey),
    userId: p.userId,
    kind: p.kind,
    horizon,
    summary: clipText(p.summary, 220),
    rationale: clipText(p.rationale, 400),
    targetEntityIds: unique(p.targetEntityIds),
    targetHyperedgeIds: unique(p.targetHyperedgeIds),
    evidenceClaimIds: unique(p.evidenceClaimIds),
    causalEdgeIds: unique(p.causalEdgeIds),
    dreamRunId: p.dreamRunId,
    confidence,
    belief: {
      mean: confidence,
      variance: Math.min(0.25, Math.max(0, p.belief.variance)),
      observationCount: Math.max(0, Math.floor(p.belief.observationCount)),
      calibrationBucket: p.belief.calibrationBucket,
    },
    targetWindow,
    intervention: {
      channel: channelForKind(p.kind, p.sensitivity),
      ownerPersonaId: p.ownerPersonaId,
      framingHint: clipText(
        `Gentle ${p.kind.toLowerCase()} check-in grounded in remembered context`,
        200
      ),
      optimalWindow: targetWindow,
      urgency,
      expectedValue: clampProbability(confidence * 0.9),
      requiresFocusClear: p.kind !== 'Risk',
    },
    status: 'active',
    outcome: null,
    domain: p.domain,
    sensitivity: p.sensitivity,
    createdAt: p.nowIso,
    updatedAt: p.nowIso,
    forgottenAt: null,
  };
}
