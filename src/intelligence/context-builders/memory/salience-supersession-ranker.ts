/**
 * Supersession-Aware Salience Ranker (`CONTEXT_SALIENCE_RANKING`).
 *
 * Ranks retrieved turn memories deterministically under tight context budgets:
 *   score = baseRelevance * recencyFactor * corroborationFactor * supersessionFactor
 *
 * Invariants:
 * - Safety/crisis memories are pinned (`Infinity`) and never evicted or demoted.
 * - Superseded or contradicted memories receive a strong multiplicative penalty (`0.18`).
 * - Corroborated memories receive a bounded logarithmic boost (capped at `1.35`).
 * - Off by default (`CONTEXT_SALIENCE_RANKING=off`) returns the input order unchanged.
 *
 * @module intelligence/context-builders/memory/salience-supersession-ranker
 */

import { flagOn, type Env } from '../../../config/env-flag.js';

interface RankableTurnMemory {
  readonly id: string;
  readonly relevance?: number;
  readonly relevanceScore?: number;
  readonly createdAt?: Date | string | number;
  readonly updatedAt?: Date | string | number;
  readonly type?: string;
  readonly category?: string;
  readonly superseded?: boolean;
  readonly supersededBy?: string | null;
  readonly contradicted?: boolean;
  readonly status?: string;
  readonly corroborationCount?: number;
  readonly isCrisisOrSafety?: boolean;
}

const HALF_LIFE_DAYS = 45;
const MIN_RECENCY_FLOOR = 0.45;
const SUPERSEDED_PENALTY = 0.18;
const CONTRADICTED_PENALTY = 0.25;
const MAX_CORROBORATION_BOOST = 1.35;
const MS_PER_DAY = 86_400_000;

function isSafetyPinned(memory: RankableTurnMemory): boolean {
  if (memory.isCrisisOrSafety === true) return true;
  const tag = `${memory.type ?? ''} ${memory.category ?? ''}`.toLowerCase();
  return tag.includes('crisis') || tag.includes('safety');
}

function parseTimestampMs(raw: Date | string | number | undefined): number | null {
  if (raw === undefined) return null;
  if (raw instanceof Date) {
    const t = raw.getTime();
    return Number.isFinite(t) ? t : null;
  }
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

function scoreMemorySalience(memory: RankableTurnMemory, nowMs: number): number {
  if (isSafetyPinned(memory)) return Number.POSITIVE_INFINITY;

  const rawRel = memory.relevance ?? memory.relevanceScore ?? 0;
  const base = Number.isFinite(rawRel) ? Math.max(0, rawRel) : 0;
  const ts = parseTimestampMs(memory.updatedAt) ?? parseTimestampMs(memory.createdAt);
  let recency = 1.0;
  if (ts !== null) {
    const ageDays = Math.max(0, (nowMs - ts) / MS_PER_DAY);
    const decay = Math.pow(0.5, ageDays / HALF_LIFE_DAYS);
    recency = Math.max(MIN_RECENCY_FLOOR, decay);
  }

  const corroborations = Math.max(0, memory.corroborationCount ?? 0);
  const corroborationFactor = Math.min(
    MAX_CORROBORATION_BOOST,
    1 + 0.15 * Math.log2(1 + corroborations)
  );

  const isSuperseded =
    memory.superseded === true ||
    (typeof memory.supersededBy === 'string' && memory.supersededBy.length > 0) ||
    memory.status === 'superseded';
  const isContradicted = memory.contradicted === true || memory.status === 'contradicted';

  let integrityFactor = 1.0;
  if (isSuperseded) integrityFactor *= SUPERSEDED_PENALTY;
  if (isContradicted) integrityFactor *= CONTRADICTED_PENALTY;

  return Math.round(base * recency * corroborationFactor * integrityFactor * 10_000) / 10_000;
}

/**
 * Re-rank retrieved turn memories by supersession-aware salience when
 * `CONTEXT_SALIENCE_RANKING=on`. Preserves original order when off.
 */
export function rankMemoriesBySalience<T extends RankableTurnMemory>(
  memories: readonly T[],
  options?: { readonly nowMs?: number; readonly env?: Env }
): T[] {
  if (!flagOn('CONTEXT_SALIENCE_RANKING', options?.env) || memories.length <= 1) {
    return [...memories];
  }
  const nowMs = options?.nowMs ?? Date.now();
  return memories
    .map((memory, index) => ({
      memory,
      index,
      score: scoreMemorySalience(memory, nowMs),
    }))
    .sort((a, b) => (b.score !== a.score ? b.score - a.score : a.index - b.index))
    .map((entry) => entry.memory);
}
