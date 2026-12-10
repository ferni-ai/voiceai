/**
 * Weekly Schema & Life-Arc Dream cadence:
 * - Multi-week trajectory shift detection across domains (earlier vs recent valence)
 * - Recurring emotional/behavioral motif detection (>=2 distinct weeks, >=3 occurrences)
 * - Long-term goal momentum scoring (`accelerating` | `steady` | `stalled` | `at_risk`)
 * - Clean port invocation hook for weekly concept/MKB evolution
 *
 * Pure use-case module: zero Firestore or vendor SDK imports. Zero-PII structured logs.
 *
 * @module intelligence/dreaming/weekly-dream
 */

import type { Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import {
  createDreamRunCounts,
  type DreamDomain,
  type DreamRunCounts,
} from './domain/dream-types.js';
import { dreamingEnabled, type SafetyGateOutcome } from './dream-gates.js';
import type { CadenceExecutionResult } from './micro-dream.js';
import type {
  ConceptEvolutionHookRequest,
  DreamEpisodeItem,
  GoalMomentumUpdate,
  RecurringMotif,
  TrajectoryShift,
  WeeklyDreamInput,
  WeeklyDreamPort,
  WeeklyGoalTelemetry,
  WeeklyLifeArcSynthesis,
} from './ports/dream-ports.js';

const log = createLogger({ module: 'weekly-dream' });

const TRAJECTORY_SHIFT_THRESHOLD = 0.2;
const MOTIF_MIN_DISTINCT_WEEKS = 2;
const MOTIF_MIN_OCCURRENCES = 3;

function isoWeekBucket(isoTimestamp: string): string {
  const date = new Date(isoTimestamp);
  const utc = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Computes multi-week domain valence trajectory shifts comparing earlier vs recent episodes. */
export function computeTrajectoryShifts(episodes: readonly DreamEpisodeItem[]): TrajectoryShift[] {
  const valid = episodes
    .filter((e) => e.forgottenAt === null)
    .sort((a, b) => Date.parse(a.occurredAt) - Date.parse(b.occurredAt));

  const byDomain = new Map<DreamDomain, number[]>();
  for (const ep of valid) {
    for (const domain of ep.domains) {
      const list = byDomain.get(domain) ?? [];
      list.push(ep.valence);
      byDomain.set(domain, list);
    }
  }

  const shifts: TrajectoryShift[] = [];
  for (const [domain, values] of byDomain.entries()) {
    if (values.length < 4) continue;
    const mid = Math.floor(values.length / 2);
    const earlier = values.slice(0, mid);
    const recent = values.slice(mid);
    const earlierMean = earlier.reduce((sum, v) => sum + v, 0) / earlier.length;
    const recentMean = recent.reduce((sum, v) => sum + v, 0) / recent.length;
    const delta = recentMean - earlierMean;
    if (Math.abs(delta) >= TRAJECTORY_SHIFT_THRESHOLD) {
      shifts.push({
        domain,
        earlierMeanValence: round2(earlierMean),
        recentMeanValence: round2(recentMean),
        delta: round2(delta),
        direction: delta > 0 ? 'rising' : 'declining',
      });
    } else if (Math.abs(earlierMean) >= 0.4 && Math.abs(recentMean) < Math.abs(earlierMean)) {
      shifts.push({
        domain,
        earlierMeanValence: round2(earlierMean),
        recentMeanValence: round2(recentMean),
        delta: round2(delta),
        direction: 'stabilizing',
      });
    }
  }
  return shifts;
}

/** Detects recurring emotional/behavioral motifs spanning >=2 distinct weeks and >=3 occurrences. */
export function detectRecurringMotifs(episodes: readonly DreamEpisodeItem[]): RecurringMotif[] {
  const valid = episodes.filter((e) => e.forgottenAt === null);
  const tracker = new Map<
    string,
    {
      readonly domain: DreamDomain;
      readonly tag: string;
      readonly weeks: Set<string>;
      count: number;
    }
  >();

  for (const ep of valid) {
    const week = isoWeekBucket(ep.occurredAt);
    for (const domain of ep.domains) {
      for (const rawTag of ep.emotionTags) {
        const tag = rawTag.trim().toLowerCase();
        if (!tag) continue;
        const key = `${domain}|${tag}`;
        const entry = tracker.get(key) ?? { domain, tag, weeks: new Set<string>(), count: 0 };
        entry.weeks.add(week);
        entry.count++;
        tracker.set(key, entry);
      }
    }
  }

  const motifs: RecurringMotif[] = [];
  for (const entry of tracker.values()) {
    if (entry.weeks.size >= MOTIF_MIN_DISTINCT_WEEKS && entry.count >= MOTIF_MIN_OCCURRENCES) {
      motifs.push({
        domain: entry.domain,
        tag: entry.tag,
        distinctWeeks: entry.weeks.size,
        occurrenceCount: entry.count,
      });
    }
  }
  return motifs.sort((a, b) => b.occurrenceCount - a.occurrenceCount);
}

/** Scores long-term goal momentum over multi-week completion telemetry. */
export function computeGoalMomentum(goals: readonly WeeklyGoalTelemetry[]): GoalMomentumUpdate[] {
  const updates: GoalMomentumUpdate[] = [];
  for (const goal of goals) {
    if (goal.forgottenAt !== null) continue;
    const total = goal.completedCount + goal.slippedCount;
    const completionRate = total > 0 ? round2(goal.completedCount / total) : 0;
    let momentum: GoalMomentumUpdate['momentum'];
    if (total === 0 || (goal.activeWeeks >= 3 && goal.completedCount === 0)) {
      momentum = 'stalled';
    } else if (completionRate >= 0.75) {
      momentum = 'accelerating';
    } else if (completionRate >= 0.45) {
      momentum = 'steady';
    } else {
      momentum = 'at_risk';
    }
    updates.push({
      goalEntityId: goal.goalEntityId,
      domain: goal.domain,
      completionRate,
      momentum,
    });
  }
  return updates;
}

export interface WeeklyDreamExecutionOptions {
  readonly userId: string;
  readonly periodKey: string;
  readonly forgetGeneration: number;
  readonly now: Date;
  readonly env?: Env;
  readonly verifyBeforeWrite?: () => Promise<SafetyGateOutcome>;
}

/** Runs the Weekly Schema & Life-Arc Dream cadence and invokes the concept-evolution hook. */
export async function executeWeeklyDream(
  port: WeeklyDreamPort,
  opts: WeeklyDreamExecutionOptions
): Promise<CadenceExecutionResult> {
  if (!dreamingEnabled(opts.env)) return { ok: false, skipReason: 'flag_off' };

  const nowIso = opts.now.toISOString();
  const input: WeeklyDreamInput = await port.loadWeeklyInputs(opts.userId, {
    periodKey: opts.periodKey,
    nowIso,
  });

  const activeEpisodes = input.episodes.filter((e) => e.forgottenAt === null);
  const trajectoryShifts = computeTrajectoryShifts(activeEpisodes);
  const motifs = detectRecurringMotifs(activeEpisodes);
  const goalMomentum = computeGoalMomentum(input.goals);

  const synthesis: WeeklyLifeArcSynthesis = {
    periodKey: opts.periodKey,
    forgetGeneration: opts.forgetGeneration,
    trajectoryShifts,
    motifs,
    goalMomentum,
    synthesizedAtIso: nowIso,
  };

  const eligibleCandidates = input.openLabelCandidates.filter(
    (c) => c.instanceCount >= 3 && c.distinctSessions >= 2
  );
  const candidateDomains = [...new Set(eligibleCandidates.map((c) => c.domain))];

  if (opts.verifyBeforeWrite) {
    const check = await opts.verifyBeforeWrite();
    if (!check.allowed) return { ok: false, skipReason: check.reason };
  }

  await port.recordLifeArcSynthesis(opts.userId, synthesis);

  const hookReq: ConceptEvolutionHookRequest = {
    periodKey: opts.periodKey,
    forgetGeneration: opts.forgetGeneration,
    candidateCount: eligibleCandidates.length,
    domains: candidateDomains,
    requestedAtIso: nowIso,
  };
  const hookRes = await port.invokeConceptEvolution(opts.userId, hookReq);

  const counts: DreamRunCounts = createDreamRunCounts({
    episodesReplayed: activeEpisodes.length,
    trajectoryShiftsFound: trajectoryShifts.length,
    motifsDetected: motifs.length,
    goalMomentumUpdated: goalMomentum.length,
    conceptHooksInvoked: hookRes.invoked ? 1 : 0,
  });

  log.info(
    { uid: opts.userId, cadence: 'weekly', periodKey: opts.periodKey, counts },
    'Weekly Dream completed'
  );
  return { ok: true, counts };
}
