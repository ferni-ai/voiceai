/**
 * Bi-temporal contradiction/supersession and hybrid dense + BM25 + temporal
 * retrieval engine for Ferni's unified memory ontology.
 *
 * Pure L3:memory domain logic (zero Firestore/vendor imports):
 * - Explicit `validFrom` / `validTo` point-in-time validity filtering
 * - Automatic contradiction detection & supersession (closes `validTo` without
 *   destroying provenance history)
 * - Hybrid retrieval fusing dense cosine similarity, BM25 lexical score, and
 *   exponential temporal salience decay
 *
 * @module memory/ontology/use-cases/bitemporal-recall
 */

import { flagOn, type Env } from '../../../config/env-flag.js';

export function bitemporalMemoryEnabled(env: Env = process.env): boolean {
  return flagOn('BITEMPORAL_MEMORY_ENGINE', env);
}

export interface BiTemporalClaim {
  readonly id: string;
  readonly subjectKey: string;
  readonly predicate: string;
  readonly value: string;
  readonly text: string;
  readonly validFrom: string;
  readonly validTo: string | null;
  readonly recordedAt: string;
  readonly confidence: number;
  readonly embedding?: readonly number[];
  readonly supersededBy?: string;
}

interface SupersessionOutcome {
  readonly updatedClaims: readonly BiTemporalClaim[];
  readonly supersededIds: readonly string[];
}

interface HybridRecallQuery {
  readonly queryText: string;
  readonly queryEmbedding?: readonly number[];
  readonly asOfIso?: string;
  readonly limit?: number;
  readonly halfLifeDays?: number;
}

interface ScoredBiTemporalClaim {
  readonly claim: BiTemporalClaim;
  readonly score: number;
  readonly denseScore: number;
  readonly bm25Score: number;
  readonly temporalScore: number;
}

function normalizeValue(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, ' ');
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

function cosineSimilarity(a?: readonly number[], b?: readonly number[]): number {
  if (!a || !b || a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!;
    magA += a[i]! * a[i]!;
    magB += b[i]! * b[i]!;
  }
  if (magA === 0 || magB === 0) return 0;
  return Math.max(0, Math.min(1, dot / (Math.sqrt(magA) * Math.sqrt(magB))));
}

function isValidAt(claim: BiTemporalClaim, asOfMs: number): boolean {
  const fromMs = Date.parse(claim.validFrom);
  if (Number.isFinite(fromMs) && fromMs > asOfMs) return false;
  if (claim.validTo === null) return true;
  const toMs = Date.parse(claim.validTo);
  return !Number.isFinite(toMs) || asOfMs < toMs;
}

/**
 * Apply bi-temporal contradiction supersession: closes `validTo` on any currently
 * active claim sharing `(subjectKey, predicate)` whose normalized `value`
 * contradicts the incoming claim, while preserving full provenance history.
 */
export function supersedeContradictingClaims(
  existing: readonly BiTemporalClaim[],
  incoming: BiTemporalClaim,
  nowIso = incoming.validFrom
): SupersessionOutcome {
  const incomingNorm = normalizeValue(incoming.value);
  const supersededIds: string[] = [];

  const updated = existing.map((claim) => {
    const sameFactSlot =
      claim.subjectKey === incoming.subjectKey && claim.predicate === incoming.predicate;
    const isActive = claim.validTo === null;
    const contradicts = normalizeValue(claim.value) !== incomingNorm;

    if (sameFactSlot && isActive && contradicts) {
      supersededIds.push(claim.id);
      return {
        ...claim,
        validTo: nowIso,
        supersededBy: incoming.id,
      };
    }
    return claim;
  });

  return {
    updatedClaims: [...updated, incoming],
    supersededIds,
  };
}

/**
 * Hybrid dense + BM25 + bi-temporal salience ranker.
 * Filters strictly to claims valid at `query.asOfIso` (defaults to current time)
 * so superseded facts never leak into active recall.
 */
export function rankBiTemporalHybridRecall(
  claims: readonly BiTemporalClaim[],
  query: HybridRecallQuery
): ScoredBiTemporalClaim[] {
  const asOfMs = query.asOfIso ? Date.parse(query.asOfIso) : Date.now();
  const halfLifeDays = query.halfLifeDays ?? 30;
  const limit = query.limit ?? 10;

  const active = claims.filter((c) => isValidAt(c, asOfMs));
  if (active.length === 0) return [];

  const queryTerms = tokenize(query.queryText);
  const docTokens = active.map((c) => tokenize(c.text));
  const avgDocLen = docTokens.reduce((sum, t) => sum + t.length, 0) / Math.max(1, docTokens.length);

  // Document frequency per query term for BM25 IDF
  const docFreq = new Map<string, number>();
  for (const term of new Set(queryTerms)) {
    let count = 0;
    for (const tokens of docTokens) {
      if (tokens.includes(term)) count += 1;
    }
    docFreq.set(term, count);
  }

  const k1 = 1.2;
  const b = 0.75;
  const n = active.length;

  const scored: ScoredBiTemporalClaim[] = active.map((claim, idx) => {
    const tokens = docTokens[idx]!;
    const docLen = Math.max(1, tokens.length);

    let bm25Raw = 0;
    for (const term of queryTerms) {
      const tf = tokens.filter((t) => t === term).length;
      if (tf === 0) continue;
      const df = docFreq.get(term) ?? 0;
      const idf = Math.log(1 + (n - df + 0.5) / (df + 0.5));
      bm25Raw +=
        (idf * tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * docLen) / Math.max(1, avgDocLen)));
    }
    const bm25Score = Math.min(1, bm25Raw / Math.max(1, queryTerms.length * 1.5));

    const denseScore = cosineSimilarity(query.queryEmbedding, claim.embedding);

    const recordedMs = Date.parse(claim.recordedAt);
    const ageDays = Number.isFinite(recordedMs)
      ? Math.max(0, (asOfMs - recordedMs) / (1000 * 60 * 60 * 24))
      : 0;
    const temporalScore = Math.pow(0.5, ageDays / Math.max(1, halfLifeDays));

    const hasDense = Boolean(query.queryEmbedding && claim.embedding);
    const score = hasDense
      ? 0.5 * denseScore + 0.3 * bm25Score + 0.2 * temporalScore
      : 0.7 * bm25Score + 0.3 * temporalScore;

    return {
      claim,
      score: Math.round(score * 10_000) / 10_000,
      denseScore: Math.round(denseScore * 10_000) / 10_000,
      bm25Score: Math.round(bm25Score * 10_000) / 10_000,
      temporalScore: Math.round(temporalScore * 10_000) / 10_000,
    };
  });

  return scored.sort((a, bScore) => bScore.score - a.score).slice(0, limit);
}
