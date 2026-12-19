/**
 * Closed-Loop Outcome-Weighted Memory Consolidation Policy.
 *
 * Pure L2/L3 bi-temporal memory consolidation engine that connects episodic
 * retention and semantic promotion directly to observed behavioral outcomes
 * (helpful recall, ignored recall, user contradiction, goal progress, action
 * completion), with deterministic contradiction supersession (`validTo`).
 *
 * Zero vendor SDKs, zero network I/O, zero PII logging.
 *
 * @module services/platform/outcome-weighted-consolidation
 */

type MemoryOutcomeSignal =
  | 'helpful_recall'
  | 'ignored_recall'
  | 'user_contradicted'
  | 'goal_progressed'
  | 'action_completed';

type ConsolidationAction =
  'promote_semantic' | 'retain_episodic' | 'decay_archive' | 'supersede_contradicted';

export interface BiTemporalMemoryRecord {
  readonly memoryId: string;
  readonly factKey: string;
  readonly summary: string;
  readonly tier: 'episodic' | 'semantic';
  readonly validFromMs: number;
  readonly validToMs: number | null;
  readonly lastAccessedMs: number;
  readonly baseHalfLifeDays: number;
  readonly provenanceConfidence: number;
  readonly outcomeSignals: readonly MemoryOutcomeSignal[];
}

export interface ConsolidationPolicy {
  readonly promoteMinRetentionScore: number;
  readonly promoteMinPositiveOutcomes: number;
  readonly archiveBelowRetentionScore: number;
  readonly contradictionArchiveThreshold: number;
  readonly minHalfLifeDays: number;
  readonly maxHalfLifeDays: number;
}

interface ConsolidatedMemoryDecision {
  readonly memoryId: string;
  readonly factKey: string;
  readonly action: ConsolidationAction;
  readonly retentionScore: number;
  readonly effectiveHalfLifeDays: number;
  readonly supersededByMemoryId: string | null;
  readonly newValidToMs: number | null;
  readonly reasonCode:
    | 'PROMOTED_HIGH_UTILITY'
    | 'RETAINED_ACTIVE_EPISODIC'
    | 'ARCHIVED_LOW_RETENTION'
    | 'SUPERSEDED_BY_NEWER_FACT'
    | 'SUPERSEDED_BY_USER_CONTRADICTION';
}

export interface MemoryConsolidationReport {
  readonly evaluatedAtMs: number;
  readonly totalEvaluated: number;
  readonly promotedCount: number;
  readonly retainedCount: number;
  readonly archivedCount: number;
  readonly supersededCount: number;
  readonly decisions: readonly ConsolidatedMemoryDecision[];
}

export const DEFAULT_CONSOLIDATION_POLICY: ConsolidationPolicy = {
  promoteMinRetentionScore: 0.72,
  promoteMinPositiveOutcomes: 2,
  archiveBelowRetentionScore: 0.25,
  contradictionArchiveThreshold: 1,
  minHalfLifeDays: 3,
  maxHalfLifeDays: 365,
};

const MS_PER_DAY = 86_400_000;

const SIGNAL_WEIGHTS: Record<MemoryOutcomeSignal, number> = {
  helpful_recall: 0.35,
  goal_progressed: 0.5,
  action_completed: 0.45,
  ignored_recall: -0.18,
  user_contradicted: -0.85,
};

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function computeOutcomeStats(signals: readonly MemoryOutcomeSignal[]): {
  readonly multiplier: number;
  readonly positiveCount: number;
  readonly contradictionCount: number;
} {
  let delta = 0;
  let positiveCount = 0;
  let contradictionCount = 0;
  for (const signal of signals) {
    delta += SIGNAL_WEIGHTS[signal];
    if (
      signal === 'helpful_recall' ||
      signal === 'goal_progressed' ||
      signal === 'action_completed'
    ) {
      positiveCount += 1;
    }
    if (signal === 'user_contradicted') {
      contradictionCount += 1;
    }
  }
  return {
    multiplier: clamp(1 + delta, 0.2, 4.0),
    positiveCount,
    contradictionCount,
  };
}

function findNewestByFactKey(
  records: readonly BiTemporalMemoryRecord[]
): ReadonlyMap<string, BiTemporalMemoryRecord> {
  const newest = new Map<string, BiTemporalMemoryRecord>();
  for (const record of records) {
    if (record.validToMs !== null) continue;
    const current = newest.get(record.factKey);
    if (!current || record.validFromMs > current.validFromMs) {
      newest.set(record.factKey, record);
    }
  }
  return newest;
}

function makeDecision(
  record: BiTemporalMemoryRecord,
  action: ConsolidationAction,
  reasonCode: ConsolidatedMemoryDecision['reasonCode'],
  metrics: {
    readonly retentionScore: number;
    readonly effectiveHalfLifeDays: number;
    readonly supersededByMemoryId?: string | null;
    readonly newValidToMs?: number | null;
  }
): ConsolidatedMemoryDecision {
  return {
    memoryId: record.memoryId,
    factKey: record.factKey,
    action,
    retentionScore: metrics.retentionScore,
    effectiveHalfLifeDays: metrics.effectiveHalfLifeDays,
    supersededByMemoryId: metrics.supersededByMemoryId ?? null,
    newValidToMs: metrics.newValidToMs !== undefined ? metrics.newValidToMs : record.validToMs,
    reasonCode,
  };
}

function evaluateSingleRecord(
  record: BiTemporalMemoryRecord,
  newestByFactKey: ReadonlyMap<string, BiTemporalMemoryRecord>,
  nowMs: number,
  policy: ConsolidationPolicy
): ConsolidatedMemoryDecision {
  const stats = computeOutcomeStats(record.outcomeSignals);
  const provenance = clamp(record.provenanceConfidence, 0.1, 1.0);
  const effectiveHalfLifeDays = round4(
    clamp(
      record.baseHalfLifeDays * stats.multiplier * provenance,
      policy.minHalfLifeDays,
      policy.maxHalfLifeDays
    )
  );
  const ageDays = Math.max(0, (nowMs - record.lastAccessedMs) / MS_PER_DAY);
  const decayFactor = Math.pow(0.5, ageDays / effectiveHalfLifeDays);
  const retentionScore = round4(clamp(decayFactor * (0.5 + 0.5 * provenance), 0, 1));
  const base = { retentionScore, effectiveHalfLifeDays };

  const newest = newestByFactKey.get(record.factKey);
  if (
    record.validToMs === null &&
    newest &&
    newest.memoryId !== record.memoryId &&
    newest.validFromMs > record.validFromMs
  ) {
    return makeDecision(record, 'supersede_contradicted', 'SUPERSEDED_BY_NEWER_FACT', {
      ...base,
      supersededByMemoryId: newest.memoryId,
      newValidToMs: newest.validFromMs,
    });
  }

  if (stats.contradictionCount >= policy.contradictionArchiveThreshold) {
    return makeDecision(record, 'supersede_contradicted', 'SUPERSEDED_BY_USER_CONTRADICTION', {
      ...base,
      newValidToMs: record.validToMs ?? nowMs,
    });
  }

  if (
    record.tier === 'episodic' &&
    retentionScore >= policy.promoteMinRetentionScore &&
    stats.positiveCount >= policy.promoteMinPositiveOutcomes
  ) {
    return makeDecision(record, 'promote_semantic', 'PROMOTED_HIGH_UTILITY', base);
  }

  if (retentionScore < policy.archiveBelowRetentionScore) {
    return makeDecision(record, 'decay_archive', 'ARCHIVED_LOW_RETENTION', {
      ...base,
      newValidToMs: record.validToMs ?? nowMs,
    });
  }

  return makeDecision(record, 'retain_episodic', 'RETAINED_ACTIVE_EPISODIC', base);
}

/**
 * Evaluates a batch of bi-temporal memory records against observed behavioral
 * outcomes and returns a deterministic consolidation and supersession plan.
 */
export function evaluateMemoryConsolidation(
  records: readonly BiTemporalMemoryRecord[],
  nowMs: number,
  policy: ConsolidationPolicy = DEFAULT_CONSOLIDATION_POLICY
): MemoryConsolidationReport {
  const newestByFactKey = findNewestByFactKey(records);
  const decisions = records.map((record) =>
    evaluateSingleRecord(record, newestByFactKey, nowMs, policy)
  );

  let promotedCount = 0;
  let retainedCount = 0;
  let archivedCount = 0;
  let supersededCount = 0;

  for (const decision of decisions) {
    if (decision.action === 'promote_semantic') promotedCount += 1;
    else if (decision.action === 'retain_episodic') retainedCount += 1;
    else if (decision.action === 'decay_archive') archivedCount += 1;
    else supersededCount += 1;
  }

  return {
    evaluatedAtMs: nowMs,
    totalEvaluated: decisions.length,
    promotedCount,
    retainedCount,
    archivedCount,
    supersededCount,
    decisions,
  };
}
