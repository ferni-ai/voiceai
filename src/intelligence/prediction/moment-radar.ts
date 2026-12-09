/**
 * Moment Radar & `OntologyPrediction` Generator.
 *
 * Synthesizes typed PR 2.2-compatible `OntologyPrediction` records across all four kinds
 * (`Anticipation`, `Risk`, `Opportunity`, `Prediction`) from active `OntologyEntity`,
 * `OntologyEdge` (causal/temporal), and `OntologyHyperedge` (`cueTrigger`, upcoming events,
 * recurring anniversaries, deadline windows), with exact provenance IDs, time windows,
 * lead-time triggers, and strict exclusion of forgotten/retracted/invalidated records.
 *
 * Pure domain module: zero Firestore imports, zero raw PII in logs.
 *
 * @module intelligence/prediction/moment-radar
 */

import { createLogger } from '../../utils/safe-logger.js';
import { isPredictiveCompanionEnabled } from './flags.js';
import {
  DAY_MS,
  FORWARD_PREDICTION_PREDICATES,
  OPPORTUNITY_PREDICATES,
  RISK_PREDICATES,
  buildRadarPrediction,
  isTemporalActive,
  maxSensitivity,
} from './moment-radar-helpers.js';
import { clampProbability } from './outcome-calibrator.js';
import type {
  PlattParameters,
  PredictionSensitivityTier,
  PredictionWindow,
  RadarEdgeInput,
  RadarEntityInput,
  RadarHyperedgeInput,
  RadarPersonaId,
  RadarPredictionKind,
  RadarPredictionRecord,
} from './types.js';

const log = createLogger({ module: 'moment-radar' });
const DEFAULT_LEAD_TIME_DAYS = 7;
const DEFAULT_MIN_CONFIDENCE = 0.45;

export interface MomentRadarInput {
  readonly userId: string;
  readonly nowIso: string;
  readonly entities: readonly RadarEntityInput[];
  readonly edges: readonly RadarEdgeInput[];
  readonly hyperedges: readonly RadarHyperedgeInput[];
  readonly leadTimeDays?: number;
  readonly minConfidence?: number;
  readonly ownerPersonaId?: RadarPersonaId;
  readonly dreamRunId?: string | null;
  readonly platt?: PlattParameters;
  readonly env?: Record<string, string | undefined>;
}

export interface MomentRadarResult {
  readonly predictions: readonly RadarPredictionRecord[];
  readonly skippedInactiveCount: number;
  readonly skippedFlagOff: boolean;
}

interface RadarSweepCtx {
  readonly input: MomentRadarInput;
  readonly nowMs: number;
  readonly leadDays: number;
  readonly ownerPersonaId: RadarPersonaId;
  readonly dreamRunId: string | null;
  readonly activeEntities: ReadonlyMap<string, RadarEntityInput>;
  readonly forgottenEntityIds: ReadonlySet<string>;
}

function collectHyperedgePrediction(
  he: RadarHyperedgeInput,
  ctx: RadarSweepCtx
): { prediction?: RadarPredictionRecord; skipped?: boolean } {
  const roleIds = he.roles.map((r) => r.entityId);
  if (
    he.forgottenAt !== null ||
    he.lifecycle === 'cancelled' ||
    !isTemporalActive(he.temporal, ctx.nowMs) ||
    roleIds.some((id) => ctx.forgottenEntityIds.has(id)) ||
    he.cueTrigger?.cancelledAt != null
  ) {
    return { skipped: true };
  }

  const tiers: PredictionSensitivityTier[] = [he.sensitivity];
  for (const id of roleIds) {
    const entity = ctx.activeEntities.get(id);
    if (entity) tiers.push(entity.sensitivity);
  }
  const anchorIso = he.cueTrigger?.fireAt ?? he.temporal.validFrom;
  const anchorMs = anchorIso ? Date.parse(anchorIso) : Number.NaN;
  const effectiveLeadDays = he.cueTrigger?.leadDays ?? ctx.leadDays;
  const isUpcoming =
    !Number.isNaN(anchorMs) &&
    anchorMs >= ctx.nowMs &&
    anchorMs - effectiveLeadDays * DAY_MS <= ctx.nowMs;

  const eligibleLifecycle =
    he.lifecycle === 'planned' || he.lifecycle === 'upcoming' || he.cueTrigger !== undefined;
  if (!eligibleLifecycle || (!isUpcoming && he.cueTrigger?.kind !== 'next_call')) return {};

  const startMs = Number.isNaN(anchorMs)
    ? ctx.nowMs
    : Math.max(ctx.nowMs, anchorMs - effectiveLeadDays * DAY_MS);
  const endMs = Number.isNaN(anchorMs) ? ctx.nowMs + effectiveLeadDays * DAY_MS : anchorMs;
  const kind: RadarPredictionKind =
    he.cueTrigger?.kind === 'date_after' || he.cueTrigger?.kind === 'topic_mentioned'
      ? 'Prediction'
      : 'Anticipation';

  return {
    prediction: buildRadarPrediction({
      userId: ctx.input.userId,
      nowIso: ctx.input.nowIso,
      nowMs: ctx.nowMs,
      kind,
      sourceKey: `he:${he.id}:${he.cueTrigger?.kind ?? he.lifecycle}`,
      summary: `Upcoming moment (${he.trigger}): ${he.summary}`,
      rationale: `Active hyperedge ${he.id} enters its ${effectiveLeadDays}d lead window.`,
      targetEntityIds: roleIds,
      targetHyperedgeIds: [he.id],
      evidenceClaimIds: he.evidenceClaimIds,
      causalEdgeIds: [],
      rawConfidence: he.belief.mean,
      belief: he.belief,
      targetWindow: {
        startAt: new Date(startMs).toISOString(),
        endAt: new Date(Math.max(startMs, endMs)).toISOString(),
      },
      domain: he.domain,
      sensitivity: maxSensitivity(tiers),
      ownerPersonaId: ctx.ownerPersonaId,
      dreamRunId: ctx.dreamRunId,
      platt: ctx.input.platt,
    }),
  };
}

function collectEdgePrediction(
  edge: RadarEdgeInput,
  ctx: RadarSweepCtx
): { prediction?: RadarPredictionRecord; skipped?: boolean } {
  if (
    edge.forgottenAt !== null ||
    !isTemporalActive(edge.temporal, ctx.nowMs) ||
    ctx.forgottenEntityIds.has(edge.fromId) ||
    ctx.forgottenEntityIds.has(edge.toId)
  ) {
    return { skipped: true };
  }

  const fromEntity = ctx.activeEntities.get(edge.fromId);
  const toEntity = ctx.activeEntities.get(edge.toId);
  const valence = edge.valence ?? 0;
  const isRisk = RISK_PREDICATES.has(edge.predicate) || valence < -0.15;
  const isOpportunity = !isRisk && (OPPORTUNITY_PREDICATES.has(edge.predicate) || valence > 0.15);
  const isForward =
    !isRisk &&
    !isOpportunity &&
    (FORWARD_PREDICTION_PREDICATES.has(edge.predicate) ||
      edge.views.includes('temporal') ||
      fromEntity?.type === 'habit_pattern' ||
      toEntity?.type === 'goal' ||
      toEntity?.type === 'commitment');

  const kind: RadarPredictionKind | null = isRisk
    ? 'Risk'
    : isOpportunity
      ? 'Opportunity'
      : isForward
        ? 'Prediction'
        : null;
  if (!kind) return {};

  const tiers = [edge.sensitivity, fromEntity?.sensitivity, toEntity?.sensitivity].filter(
    (t): t is PredictionSensitivityTier => t !== undefined
  );
  const rawConf = clampProbability(
    edge.belief.mean * (0.5 + 0.5 * Math.min(1, Math.max(0, edge.strength)))
  );
  const targetWindow: PredictionWindow = {
    startAt: ctx.input.nowIso,
    endAt: edge.temporal.validTo ?? new Date(ctx.nowMs + ctx.leadDays * DAY_MS).toISOString(),
  };

  return {
    prediction: buildRadarPrediction({
      userId: ctx.input.userId,
      nowIso: ctx.input.nowIso,
      nowMs: ctx.nowMs,
      kind,
      sourceKey: `edge:${edge.id}:${edge.predicate}`,
      summary: `${kind} signal via ${edge.predicate} relation in ${edge.domain} domain`,
      rationale: `Active ${edge.views.join('/') || 'graph'} edge ${edge.id} with belief ${edge.belief.mean.toFixed(2)}.`,
      targetEntityIds: [edge.fromId, edge.toId],
      targetHyperedgeIds: [],
      evidenceClaimIds: edge.supportingClaimIds,
      causalEdgeIds: [edge.id],
      rawConfidence: rawConf,
      belief: edge.belief,
      targetWindow,
      domain: edge.domain,
      sensitivity: maxSensitivity(tiers),
      ownerPersonaId: ctx.ownerPersonaId,
      dreamRunId: ctx.dreamRunId,
      platt: ctx.input.platt,
    }),
  };
}

/** Generate typed PR 2.2 `OntologyPrediction` records from active ontology graph state. */
export function runMomentRadar(input: MomentRadarInput): MomentRadarResult {
  if (!isPredictiveCompanionEnabled(input.env)) {
    return { predictions: [], skippedInactiveCount: 0, skippedFlagOff: true };
  }

  const nowMs = Date.parse(input.nowIso);
  if (Number.isNaN(nowMs)) {
    return { predictions: [], skippedInactiveCount: 0, skippedFlagOff: false };
  }

  const forgottenEntityIds = new Set<string>();
  const activeEntities = new Map<string, RadarEntityInput>();
  let skippedInactiveCount = 0;

  for (const entity of input.entities) {
    if (entity.forgottenAt !== null || entity.mergedIntoId !== null) {
      forgottenEntityIds.add(entity.id);
      skippedInactiveCount++;
    } else {
      activeEntities.set(entity.id, entity);
    }
  }

  const ctx: RadarSweepCtx = {
    input,
    nowMs,
    leadDays: Math.max(1, input.leadTimeDays ?? DEFAULT_LEAD_TIME_DAYS),
    ownerPersonaId: input.ownerPersonaId ?? 'ferni',
    dreamRunId: input.dreamRunId ?? null,
    activeEntities,
    forgottenEntityIds,
  };

  const minConf = input.minConfidence ?? DEFAULT_MIN_CONFIDENCE;
  const predictions: RadarPredictionRecord[] = [];
  const seenIds = new Set<string>();
  const accept = (pred?: RadarPredictionRecord): void => {
    if (!pred || pred.confidence < minConf || seenIds.has(pred.id)) return;
    seenIds.add(pred.id);
    predictions.push(pred);
  };

  for (const he of input.hyperedges) {
    const res = collectHyperedgePrediction(he, ctx);
    if (res.skipped) skippedInactiveCount++;
    accept(res.prediction);
  }
  for (const edge of input.edges) {
    const res = collectEdgePrediction(edge, ctx);
    if (res.skipped) skippedInactiveCount++;
    accept(res.prediction);
  }

  log.debug(
    {
      emittedCount: predictions.length,
      skippedInactiveCount,
      kinds: predictions.map((p) => p.kind),
    },
    'Moment radar sweep completed'
  );
  return { predictions, skippedInactiveCount, skippedFlagOff: false };
}
