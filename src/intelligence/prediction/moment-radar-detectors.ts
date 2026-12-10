/**
 * Specialized Moment Radar detectors (spec §5.2.1):
 * - `ferniOwes` open promises (approaching -> Anticipation, overdue -> Risk)
 * - Stalled goals (`progress === 0` or `slippedCount > doneCount` over >= 14d)
 * - Relational tension / mood dips (explicit signals & negative-affect hyperedges)
 * - Celebration streaks (`consecutiveCompletions >= 3` -> Opportunity)
 *
 * Pure domain module: zero Firestore imports, zero raw PII in logs.
 *
 * @module intelligence/prediction/moment-radar-detectors
 */

import {
  DAY_MS,
  buildRadarPrediction,
  domainOwnerPersona,
  maxSensitivity,
} from './moment-radar-helpers.js';
import { clampProbability } from './outcome-calibrator.js';
import type {
  PlattParameters,
  PredictionDomain,
  PredictionSensitivityTier,
  RadarEntityInput,
  RadarFerniPromiseInput,
  RadarGoalProgressInput,
  RadarHyperedgeInput,
  RadarPersonaId,
  RadarPredictionKind,
  RadarPredictionRecord,
  RadarStreakSignalInput,
  RadarTensionSignalInput,
} from './types.js';

const MIN_STALL_DAYS = 14;
const MIN_CELEBRATION_STREAK = 3;

export interface DetectorCtx {
  readonly userId: string;
  readonly nowIso: string;
  readonly nowMs: number;
  readonly leadDays: number;
  readonly ownerPersonaOverride?: RadarPersonaId;
  readonly dreamRunId: string | null;
  readonly platt?: PlattParameters;
  readonly activeEntities: ReadonlyMap<string, RadarEntityInput>;
  readonly forgottenEntityIds: ReadonlySet<string>;
}

const ownerFor = (ctx: DetectorCtx, domain: PredictionDomain): RadarPersonaId =>
  ctx.ownerPersonaOverride ?? domainOwnerPersona(domain);

function entityTiers(
  ctx: DetectorCtx,
  base: PredictionSensitivityTier,
  ids: readonly string[]
): PredictionSensitivityTier {
  const tiers: PredictionSensitivityTier[] = [base];
  for (const id of ids) {
    const e = ctx.activeEntities.get(id);
    if (e) tiers.push(e.sensitivity);
  }
  return maxSensitivity(tiers);
}

/** Detect open `ferniOwes` promises approaching or overdue so Ferni never forgets. */
export function detectFerniOwes(
  promises: readonly RadarFerniPromiseInput[],
  ctx: DetectorCtx
): { predictions: readonly RadarPredictionRecord[]; skipped: number } {
  const predictions: RadarPredictionRecord[] = [];
  let skipped = 0;

  for (const p of promises) {
    const entityIds = p.entityIds ?? [];
    if (
      p.forgottenAt !== null ||
      p.fulfilledAt !== null ||
      entityIds.some((id) => ctx.forgottenEntityIds.has(id))
    ) {
      skipped++;
      continue;
    }

    const dueMs = p.dueAt ? Date.parse(p.dueAt) : Number.NaN;
    const isOverdue = !Number.isNaN(dueMs) && dueMs < ctx.nowMs;
    const isApproaching =
      Number.isNaN(dueMs) || (dueMs >= ctx.nowMs && dueMs - ctx.leadDays * DAY_MS <= ctx.nowMs);
    if (!isOverdue && !isApproaching) continue;

    const kind: RadarPredictionKind = isOverdue ? 'Risk' : 'Anticipation';
    const endIso =
      !Number.isNaN(dueMs) && dueMs >= ctx.nowMs
        ? new Date(dueMs).toISOString()
        : new Date(ctx.nowMs + DAY_MS).toISOString();

    predictions.push(
      buildRadarPrediction({
        userId: ctx.userId,
        nowIso: ctx.nowIso,
        nowMs: ctx.nowMs,
        kind,
        sourceKey: `ferni_owes:${p.id}:${isOverdue ? 'overdue' : 'due'}`,
        summary: `Open Ferni promise (${isOverdue ? 'overdue' : 'approaching'}): ${p.summary}`,
        rationale: `Active ferniOwes promise ${p.id} requires follow-through.`,
        targetEntityIds: entityIds,
        targetHyperedgeIds: [],
        evidenceClaimIds: p.evidenceClaimIds,
        causalEdgeIds: [],
        rawConfidence: p.belief.mean,
        belief: p.belief,
        targetWindow: { startAt: ctx.nowIso, endAt: endIso },
        domain: p.domain,
        sensitivity: entityTiers(ctx, p.sensitivity, entityIds),
        ownerPersonaId: ownerFor(ctx, p.domain),
        dreamRunId: ctx.dreamRunId,
        platt: ctx.platt,
      })
    );
  }
  return { predictions, skipped };
}

/** Detect stalled goals (`progress === 0` or `slipped > done` over >= 14d). */
export function detectStalledGoals(
  goals: readonly RadarGoalProgressInput[],
  ctx: DetectorCtx
): { predictions: readonly RadarPredictionRecord[]; skipped: number } {
  const predictions: RadarPredictionRecord[] = [];
  let skipped = 0;

  for (const g of goals) {
    if (g.forgottenAt !== null || ctx.forgottenEntityIds.has(g.entityId)) {
      skipped++;
      continue;
    }
    const isStalled =
      g.daysSinceProgress >= MIN_STALL_DAYS && (g.progress <= 0 || g.slippedCount > g.doneCount);
    if (!isStalled) continue;

    const kind: RadarPredictionKind = g.slippedCount > g.doneCount ? 'Risk' : 'Opportunity';
    predictions.push(
      buildRadarPrediction({
        userId: ctx.userId,
        nowIso: ctx.nowIso,
        nowMs: ctx.nowMs,
        kind,
        sourceKey: `stalled_goal:${g.id}`,
        summary: `Stalled goal (${g.daysSinceProgress}d without progress): ${g.summary}`,
        rationale: `Goal ${g.id} shows ${g.slippedCount} slipped vs ${g.doneCount} done over ${g.daysSinceProgress}d.`,
        targetEntityIds: [g.entityId],
        targetHyperedgeIds: [],
        evidenceClaimIds: g.evidenceClaimIds,
        causalEdgeIds: [],
        rawConfidence: g.belief.mean,
        belief: g.belief,
        targetWindow: {
          startAt: ctx.nowIso,
          endAt: new Date(ctx.nowMs + ctx.leadDays * DAY_MS).toISOString(),
        },
        domain: g.domain,
        sensitivity: entityTiers(ctx, g.sensitivity, [g.entityId]),
        ownerPersonaId: ownerFor(ctx, g.domain),
        dreamRunId: ctx.dreamRunId,
        platt: ctx.platt,
      })
    );
  }
  return { predictions, skipped };
}

/** Detect relational tension or multi-day mood dips from explicit signals and hyperedges. */
export function detectRelationalTension(
  signals: readonly RadarTensionSignalInput[],
  negativeHyperedges: readonly RadarHyperedgeInput[],
  ctx: DetectorCtx
): { predictions: readonly RadarPredictionRecord[]; skipped: number } {
  const predictions: RadarPredictionRecord[] = [];
  let skipped = 0;

  for (const s of signals) {
    if (s.forgottenAt !== null || s.entityIds.some((id) => ctx.forgottenEntityIds.has(id))) {
      skipped++;
      continue;
    }
    if (!Number.isFinite(s.severity) || s.severity < 0.4) continue;
    predictions.push(
      buildRadarPrediction({
        userId: ctx.userId,
        nowIso: ctx.nowIso,
        nowMs: ctx.nowMs,
        kind: 'Risk',
        sourceKey: `tension:${s.id}`,
        summary: `Relational or mood tension signal: ${s.summary}`,
        rationale: `Active tension signal ${s.id} with severity ${s.severity.toFixed(2)}.`,
        targetEntityIds: s.entityIds,
        targetHyperedgeIds: [],
        evidenceClaimIds: s.evidenceClaimIds,
        causalEdgeIds: [],
        rawConfidence: clampProbability(s.belief.mean * (0.5 + 0.5 * Math.min(1, s.severity))),
        belief: s.belief,
        targetWindow: {
          startAt: ctx.nowIso,
          endAt: new Date(ctx.nowMs + ctx.leadDays * DAY_MS).toISOString(),
        },
        domain: s.domain,
        sensitivity: entityTiers(ctx, s.sensitivity, s.entityIds),
        ownerPersonaId: ownerFor(ctx, s.domain),
        dreamRunId: ctx.dreamRunId,
        platt: ctx.platt,
      })
    );
  }

  for (const he of negativeHyperedges) {
    const roleIds = he.roles.map((r) => r.entityId);
    predictions.push(
      buildRadarPrediction({
        userId: ctx.userId,
        nowIso: ctx.nowIso,
        nowMs: ctx.nowMs,
        kind: 'Risk',
        sourceKey: `he_tension:${he.id}`,
        summary: `Emotional strain detected (${he.trigger}): ${he.summary}`,
        rationale: `Active hyperedge ${he.id} has negative valence ${he.affect.valence.toFixed(2)} and arousal ${he.affect.arousal.toFixed(2)}.`,
        targetEntityIds: roleIds,
        targetHyperedgeIds: [he.id],
        evidenceClaimIds: he.evidenceClaimIds,
        causalEdgeIds: [],
        rawConfidence: he.belief.mean,
        belief: he.belief,
        targetWindow: {
          startAt: ctx.nowIso,
          endAt: new Date(ctx.nowMs + ctx.leadDays * DAY_MS).toISOString(),
        },
        domain: he.domain,
        sensitivity: entityTiers(ctx, he.sensitivity, roleIds),
        ownerPersonaId: ownerFor(ctx, he.domain),
        dreamRunId: ctx.dreamRunId,
        platt: ctx.platt,
      })
    );
  }
  return { predictions, skipped };
}

/** Detect consecutive celebration streaks / quiet wins -> `Opportunity`. */
export function detectCelebrationStreaks(
  streaks: readonly RadarStreakSignalInput[],
  ctx: DetectorCtx
): { predictions: readonly RadarPredictionRecord[]; skipped: number } {
  const predictions: RadarPredictionRecord[] = [];
  let skipped = 0;

  for (const st of streaks) {
    if (st.forgottenAt !== null || ctx.forgottenEntityIds.has(st.entityId)) {
      skipped++;
      continue;
    }
    if (
      !Number.isFinite(st.consecutiveCompletions) ||
      st.consecutiveCompletions < MIN_CELEBRATION_STREAK
    ) {
      continue;
    }
    predictions.push(
      buildRadarPrediction({
        userId: ctx.userId,
        nowIso: ctx.nowIso,
        nowMs: ctx.nowMs,
        kind: 'Opportunity',
        sourceKey: `streak:${st.id}:${st.consecutiveCompletions}`,
        summary: `Celebration streak (${st.consecutiveCompletions}x): ${st.summary}`,
        rationale: `Consistent milestone streak (${st.consecutiveCompletions} completions) worth recognizing.`,
        targetEntityIds: [st.entityId],
        targetHyperedgeIds: [],
        evidenceClaimIds: st.evidenceClaimIds,
        causalEdgeIds: [],
        rawConfidence: st.belief.mean,
        belief: st.belief,
        targetWindow: {
          startAt: ctx.nowIso,
          endAt: new Date(ctx.nowMs + ctx.leadDays * DAY_MS).toISOString(),
        },
        domain: st.domain,
        sensitivity: entityTiers(ctx, st.sensitivity, [st.entityId]),
        ownerPersonaId: ownerFor(ctx, st.domain),
        dreamRunId: ctx.dreamRunId,
        platt: ctx.platt,
      })
    );
  }
  return { predictions, skipped };
}
