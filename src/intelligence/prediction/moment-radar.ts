/**
 * Moment Radar & `OntologyPrediction` Generator.
 *
 * Synthesizes typed PR 2.2-compatible `OntologyPrediction` records across all four kinds
 * (`Anticipation`, `Risk`, `Opportunity`, `Prediction`) from active `OntologyEntity`,
 * `OntologyEdge`, `OntologyHyperedge` (upcoming, `#4664` post-event `upcoming -> happened`,
 * `date_after`, `event_completed`, and negative-affect tension), plus `ferniOwes`, stalled
 * goals, relational tension, and celebration streaks, routed to W2 domain-owning personas.
 *
 * Pure domain module: zero Firestore imports, zero raw PII in logs.
 *
 * @module intelligence/prediction/moment-radar
 */

import { createLogger } from '../../utils/safe-logger.js';
import { isPredictiveCompanionEnabled } from './flags.js';
import {
  detectCelebrationStreaks,
  detectFerniOwes,
  detectRelationalTension,
  detectStalledGoals,
} from './moment-radar-detectors.js';
import {
  collectEdgePrediction,
  collectHyperedgePrediction,
  type RadarSweepCtx,
} from './moment-radar-graph.js';
import type {
  PlattParameters,
  RadarEdgeInput,
  RadarEntityInput,
  RadarFerniPromiseInput,
  RadarGoalProgressInput,
  RadarHyperedgeInput,
  RadarPersonaId,
  RadarPredictionRecord,
  RadarStreakSignalInput,
  RadarTensionSignalInput,
} from './types.js';

const log = createLogger({ module: 'moment-radar' });
const DEFAULT_LEAD_TIME_DAYS = 7;
const DEFAULT_POST_EVENT_DAYS = 3;
const DEFAULT_MIN_CONFIDENCE = 0.45;

export interface MomentRadarInput {
  readonly userId: string;
  readonly nowIso: string;
  readonly entities: readonly RadarEntityInput[];
  readonly edges: readonly RadarEdgeInput[];
  readonly hyperedges: readonly RadarHyperedgeInput[];
  readonly ferniOwes?: readonly RadarFerniPromiseInput[];
  readonly goalProgress?: readonly RadarGoalProgressInput[];
  readonly tensionSignals?: readonly RadarTensionSignalInput[];
  readonly streakSignals?: readonly RadarStreakSignalInput[];
  readonly leadTimeDays?: number;
  readonly postEventWindowDays?: number;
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
    userId: input.userId,
    nowIso: input.nowIso,
    nowMs,
    leadDays: Math.max(1, input.leadTimeDays ?? DEFAULT_LEAD_TIME_DAYS),
    postEventDays: Math.max(1, input.postEventWindowDays ?? DEFAULT_POST_EVENT_DAYS),
    ownerPersonaOverride: input.ownerPersonaId,
    dreamRunId: input.dreamRunId ?? null,
    platt: input.platt,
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

  const negativeHyperedges: RadarHyperedgeInput[] = [];
  for (const he of input.hyperedges) {
    const res = collectHyperedgePrediction(he, ctx);
    if (res.skipped) skippedInactiveCount++;
    if (res.tensionHyperedge) negativeHyperedges.push(res.tensionHyperedge);
    accept(res.prediction);
  }
  for (const edge of input.edges) {
    const res = collectEdgePrediction(edge, ctx);
    if (res.skipped) skippedInactiveCount++;
    accept(res.prediction);
  }

  const extraBatches = [
    detectFerniOwes(input.ferniOwes ?? [], ctx),
    detectStalledGoals(input.goalProgress ?? [], ctx),
    detectRelationalTension(input.tensionSignals ?? [], negativeHyperedges, ctx),
    detectCelebrationStreaks(input.streakSignals ?? [], ctx),
  ];
  for (const batch of extraBatches) {
    skippedInactiveCount += batch.skipped;
    for (const p of batch.predictions) accept(p);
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
