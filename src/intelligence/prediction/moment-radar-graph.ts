/**
 * Graph sweep collectors (`OntologyHyperedge` including `#4664` post-event transitions,
 * `date_after`/`event_completed`, `firedAt` suppression, and `OntologyEdge` causal/temporal
 * signals) for Moment Radar.
 *
 * Pure domain module: zero Firestore imports, zero raw PII in logs.
 *
 * @module intelligence/prediction/moment-radar-graph
 */

import type { DetectorCtx } from './moment-radar-detectors.js';
import {
  DAY_MS,
  FORWARD_PREDICTION_PREDICATES,
  OPPORTUNITY_PREDICATES,
  RISK_PREDICATES,
  buildRadarPrediction,
  domainOwnerPersona,
  isTemporalActive,
  maxSensitivity,
} from './moment-radar-helpers.js';
import { clampProbability } from './outcome-calibrator.js';
import type {
  PredictionSensitivityTier,
  PredictionWindow,
  RadarEdgeInput,
  RadarHyperedgeInput,
  RadarPredictionKind,
  RadarPredictionRecord,
} from './types.js';

export interface RadarSweepCtx extends DetectorCtx {
  readonly postEventDays: number;
}

export function collectHyperedgePrediction(
  he: RadarHyperedgeInput,
  ctx: RadarSweepCtx
): {
  prediction?: RadarPredictionRecord;
  tensionHyperedge?: RadarHyperedgeInput;
  skipped?: boolean;
} {
  const roleIds = he.roles.map((r) => r.entityId);
  if (
    he.forgottenAt !== null ||
    he.lifecycle === 'cancelled' ||
    he.temporal.supersededAt != null ||
    he.temporal.invalidatedAt != null ||
    roleIds.some((id) => ctx.forgottenEntityIds.has(id)) ||
    he.cueTrigger?.cancelledAt != null ||
    he.cueTrigger?.firedAt != null
  ) {
    return { skipped: true };
  }

  const tiers: PredictionSensitivityTier[] = [he.sensitivity];
  for (const id of roleIds) {
    const entity = ctx.activeEntities.get(id);
    if (entity) tiers.push(entity.sensitivity);
  }
  const ownerPersonaId = ctx.ownerPersonaOverride ?? domainOwnerPersona(he.domain);
  const cueKind = he.cueTrigger?.kind;
  const anchorIso = he.cueTrigger?.fireAt ?? he.temporal.validTo ?? he.temporal.validFrom;
  const anchorMs = anchorIso ? Date.parse(anchorIso) : Number.NaN;
  const validToMs = he.temporal.validTo ? Date.parse(he.temporal.validTo) : Number.NaN;
  const validFromMs = he.temporal.validFrom ? Date.parse(he.temporal.validFrom) : Number.NaN;

  const postAnchorMs = !Number.isNaN(anchorMs)
    ? anchorMs
    : !Number.isNaN(validToMs)
      ? validToMs
      : validFromMs;
  const isPostEventCue = cueKind === 'date_after' || cueKind === 'event_completed';
  const elapsedMs = !Number.isNaN(postAnchorMs) ? ctx.nowMs - postAnchorMs : Number.NaN;
  const isRecentPostEvent =
    !Number.isNaN(elapsedMs) && elapsedMs >= 0 && elapsedMs <= ctx.postEventDays * DAY_MS;

  if (
    isRecentPostEvent &&
    (isPostEventCue ||
      he.lifecycle === 'upcoming' ||
      he.lifecycle === 'planned' ||
      he.lifecycle === 'happened')
  ) {
    const kind: RadarPredictionKind = cueKind === 'date_after' ? 'Prediction' : 'Anticipation';
    const endMs = Math.max(ctx.nowMs, postAnchorMs + ctx.postEventDays * DAY_MS);
    return {
      prediction: buildRadarPrediction({
        userId: ctx.userId,
        nowIso: ctx.nowIso,
        nowMs: ctx.nowMs,
        kind,
        sourceKey: `he_post:${he.id}:${cueKind ?? he.lifecycle}`,
        summary: `Post-event follow-up (${he.trigger}): ${he.summary}`,
        rationale: `Hyperedge ${he.id} transitioned past event window within ${ctx.postEventDays}d follow-up window.`,
        targetEntityIds: roleIds,
        targetHyperedgeIds: [he.id],
        evidenceClaimIds: he.evidenceClaimIds,
        causalEdgeIds: [],
        rawConfidence: he.belief.mean,
        belief: he.belief,
        targetWindow: { startAt: ctx.nowIso, endAt: new Date(endMs).toISOString() },
        domain: he.domain,
        sensitivity: maxSensitivity(tiers),
        ownerPersonaId,
        dreamRunId: ctx.dreamRunId,
        platt: ctx.platt,
      }),
    };
  }

  if (!Number.isNaN(validToMs) && validToMs <= ctx.nowMs) return { skipped: true };

  const tensionHyperedge = he.affect.valence <= -0.35 && he.affect.arousal >= 0.45 ? he : undefined;
  const upcomingAnchorIso = he.cueTrigger?.fireAt ?? he.temporal.validFrom;
  const upcomingMs = upcomingAnchorIso ? Date.parse(upcomingAnchorIso) : Number.NaN;
  const effectiveLeadDays = he.cueTrigger?.leadDays ?? ctx.leadDays;
  const isUpcoming =
    !Number.isNaN(upcomingMs) &&
    upcomingMs >= ctx.nowMs &&
    upcomingMs - effectiveLeadDays * DAY_MS <= ctx.nowMs;

  const eligibleLifecycle =
    he.lifecycle === 'planned' || he.lifecycle === 'upcoming' || he.cueTrigger !== undefined;
  if (!eligibleLifecycle || (!isUpcoming && cueKind !== 'next_call')) {
    return { tensionHyperedge };
  }

  const startMs = Number.isNaN(upcomingMs)
    ? ctx.nowMs
    : Math.max(ctx.nowMs, upcomingMs - effectiveLeadDays * DAY_MS);
  const endMs = Number.isNaN(upcomingMs) ? ctx.nowMs + effectiveLeadDays * DAY_MS : upcomingMs;
  const kind: RadarPredictionKind = cueKind === 'topic_mentioned' ? 'Prediction' : 'Anticipation';

  return {
    tensionHyperedge,
    prediction: buildRadarPrediction({
      userId: ctx.userId,
      nowIso: ctx.nowIso,
      nowMs: ctx.nowMs,
      kind,
      sourceKey: `he:${he.id}:${cueKind ?? he.lifecycle}`,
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
      ownerPersonaId,
      dreamRunId: ctx.dreamRunId,
      platt: ctx.platt,
    }),
  };
}

export function collectEdgePrediction(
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
    startAt: ctx.nowIso,
    endAt: edge.temporal.validTo ?? new Date(ctx.nowMs + ctx.leadDays * DAY_MS).toISOString(),
  };

  return {
    prediction: buildRadarPrediction({
      userId: ctx.userId,
      nowIso: ctx.nowIso,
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
      ownerPersonaId: ctx.ownerPersonaOverride ?? domainOwnerPersona(edge.domain),
      dreamRunId: ctx.dreamRunId,
      platt: ctx.platt,
    }),
  };
}
