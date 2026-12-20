/**
 * Bi-Temporal Memory Supersession & Provenance Engine
 *
 * Pure deterministic episodic + semantic fact graph engine:
 * bi-temporal validity windows, contradiction supersession, provenance chains,
 * point-in-time queries, and hybrid dense + lexical + recency ranking.
 *
 * @module services/platform/bitemporal-memory-engine
 */

import type {
  BiTemporalEvalInput,
  BiTemporalEvalReport,
  BiTemporalFactInput,
  BiTemporalQueryInput,
  ContradictionEvent,
  FactSourceKind,
  RankedMemoryHit,
  ResolvedFact,
} from './bitemporal-memory-types.js';

export type { BiTemporalFactInput, BiTemporalQueryInput, FactSourceKind };

const SOURCE_AUTHORITY: Record<FactSourceKind, number> = {
  tool_verified: 1.0,
  user_explicit: 0.95,
  imported_sync: 0.8,
  user_implicit: 0.72,
  agent_inferred: 0.55,
};
const RECENCY_HALF_LIFE_MS = 30 * 24 * 60 * 60 * 1000;

const clamp01 = (v: number): number => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);
const round4 = (v: number): number => Math.round(v * 10000) / 10000;
const tokenize = (s: string): string[] =>
  s
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2);

function cosineSim(a?: number[], b?: number[]): number {
  if (!a || !b || a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  const denom = Math.sqrt(magA) * Math.sqrt(magB);
  return denom <= 0 ? 0 : clamp01((dot / denom + 1) / 2);
}

function lexicalOverlap(queryText: string | undefined, fact: ResolvedFact): number {
  if (queryText === undefined || queryText.trim().length === 0) return 0;
  const qTokens = tokenize(queryText);
  if (qTokens.length === 0) return 0;
  const doc = new Set(tokenize(`${fact.entityId} ${fact.predicate} ${fact.value}`));
  let matches = 0;
  for (const t of qTokens) if (doc.has(t)) matches += 1;
  return clamp01(matches / qTokens.length);
}

function recordContradiction(
  contradictions: ContradictionEvent[],
  prior: ResolvedFact,
  next: ResolvedFact,
  resolution: ContradictionEvent['resolution'],
  effectiveAtMs: number
): void {
  contradictions.push({
    entityId: next.entityId,
    predicate: next.predicate,
    priorFactId: prior.factId,
    priorValue: prior.value,
    newFactId: next.factId,
    newValue: next.value,
    resolution,
    effectiveAtMs,
  });
}

function applyResolution(
  leader: ResolvedFact,
  entry: ResolvedFact,
  contradictions: ContradictionEvent[]
): ResolvedFact {
  const sameValue = leader.value.trim().toLowerCase() === entry.value.trim().toLowerCase();
  const supersedes =
    !sameValue &&
    (entry.validFromMs > leader.validFromMs ||
      entry.effectiveConfidence >= leader.effectiveConfidence);

  if (supersedes) {
    leader.status = 'superseded';
    leader.supersededByFactId = entry.factId;
    if (leader.validToMs === null || leader.validToMs > entry.validFromMs) {
      leader.validToMs = entry.validFromMs;
    }
    entry.supersedesFactId = leader.factId;
    recordContradiction(contradictions, leader, entry, 'superseded_prior', entry.validFromMs);
    return entry;
  }

  if (!sameValue) {
    entry.status = 'superseded';
    entry.supersededByFactId = leader.factId;
    recordContradiction(
      contradictions,
      leader,
      entry,
      'retained_prior_higher_authority',
      entry.recordedAtMs
    );
    return leader;
  }

  entry.supersedesFactId = leader.factId;
  leader.status = 'superseded';
  leader.supersededByFactId = entry.factId;
  return entry;
}

function resolveSlotFacts(
  slotFacts: BiTemporalFactInput[],
  asOfValidMs: number,
  contradictions: ContradictionEvent[]
): { resolved: ResolvedFact[]; chain: string[] } {
  const ordered = [...slotFacts].sort(
    (a, b) =>
      a.recordedAtMs - b.recordedAtMs ||
      a.validFromMs - b.validFromMs ||
      a.factId.localeCompare(b.factId)
  );
  const resolved: ResolvedFact[] = [];
  const chain: string[] = [];
  let leader: ResolvedFact | null = null;

  for (const f of ordered) {
    const entry: ResolvedFact = {
      factId: f.factId,
      entityId: f.entityId,
      predicate: f.predicate,
      value: f.value,
      validFromMs: f.validFromMs,
      validToMs: f.validToMs ?? null,
      recordedAtMs: f.recordedAtMs,
      effectiveConfidence: round4(clamp01(f.confidence) * SOURCE_AUTHORITY[f.sourceKind]),
      sourceKind: f.sourceKind,
      sourceTurnId: f.sourceTurnId,
      status: 'active',
      supersedesFactId: null,
      supersededByFactId: null,
      embedding: f.embedding,
    };
    leader = leader === null ? entry : applyResolution(leader, entry, contradictions);
    if (entry.status === 'active' && entry.validToMs !== null && entry.validToMs <= asOfValidMs) {
      entry.status = 'expired';
    }
    resolved.push(entry);
    chain.push(entry.factId);
  }
  return { resolved, chain };
}

function isVisibleAtAsOf(fact: ResolvedFact, query: BiTemporalQueryInput): boolean {
  if (query.entityId !== undefined && fact.entityId !== query.entityId) return false;
  if (query.predicate !== undefined && fact.predicate !== query.predicate) return false;
  if (query.asOfRecordedMs !== undefined && fact.recordedAtMs > query.asOfRecordedMs) return false;
  if (query.includeSuperseded === true) return true;
  if (fact.validFromMs > query.asOfValidMs) return false;
  if (fact.validToMs !== null && fact.validToMs <= query.asOfValidMs) return false;
  return fact.status === 'active';
}

function rankFact(fact: ResolvedFact, query: BiTemporalQueryInput): RankedMemoryHit {
  const denseScore = cosineSim(query.queryEmbedding, fact.embedding);
  const lexicalScore = lexicalOverlap(query.queryText, fact);
  const recencyScore = clamp01(
    Math.pow(0.5, Math.max(0, query.asOfValidMs - fact.validFromMs) / RECENCY_HALF_LIFE_MS)
  );
  const hasDense = Array.isArray(query.queryEmbedding) && query.queryEmbedding.length > 0;
  const hasLexical = query.queryText !== undefined && query.queryText.trim().length > 0;
  let signalScore: number;
  if (hasDense && hasLexical)
    signalScore = 0.45 * denseScore + 0.35 * lexicalScore + 0.2 * recencyScore;
  else if (hasDense) signalScore = 0.7 * denseScore + 0.3 * recencyScore;
  else if (hasLexical) signalScore = 0.7 * lexicalScore + 0.3 * recencyScore;
  else signalScore = 0.55 * fact.effectiveConfidence + 0.45 * recencyScore;

  return {
    factId: fact.factId,
    entityId: fact.entityId,
    predicate: fact.predicate,
    value: fact.value,
    status: fact.status,
    denseScore: round4(denseScore),
    lexicalScore: round4(lexicalScore),
    recencyScore: round4(recencyScore),
    combinedScore: round4(clamp01(signalScore * (0.7 + 0.3 * fact.effectiveConfidence))),
    supersedesFactId: fact.supersedesFactId,
    supersededByFactId: fact.supersededByFactId,
  };
}

export function evaluateBiTemporalMemory(input: BiTemporalEvalInput): BiTemporalEvalReport {
  const { asOfRecordedMs } = input.query;
  const ingested =
    asOfRecordedMs === undefined
      ? input.facts
      : input.facts.filter((f) => f.recordedAtMs <= asOfRecordedMs);

  const grouped = new Map<string, BiTemporalFactInput[]>();
  for (const fact of ingested) {
    const key = `${fact.entityId}::${fact.predicate}`;
    const list = grouped.get(key) ?? [];
    list.push(fact);
    grouped.set(key, list);
  }

  const contradictions: ContradictionEvent[] = [];
  const allResolved: ResolvedFact[] = [];
  const provenanceChains: Array<{ slotKey: string; factIds: string[] }> = [];

  for (const [slotKey, slotFacts] of grouped.entries()) {
    const { resolved, chain } = resolveSlotFacts(
      slotFacts,
      input.query.asOfValidMs,
      contradictions
    );
    allResolved.push(...resolved);
    if (chain.length > 1) provenanceChains.push({ slotKey, factIds: chain });
  }

  const topK = Math.max(1, Math.min(50, Math.floor(input.query.topK ?? 10)));
  const hits = allResolved
    .filter((f) => isVisibleAtAsOf(f, input.query))
    .map((f) => rankFact(f, input.query))
    .sort((a, b) => b.combinedScore - a.combinedScore || a.factId.localeCompare(b.factId))
    .slice(0, topK);

  const status =
    ingested.length === 0
      ? 'empty'
      : contradictions.length > 0
        ? 'superseded_conflicts'
        : 'consistent';

  return {
    status,
    totalFactsIngested: ingested.length,
    activeFactsAtAsOf: allResolved.filter((f) => f.status === 'active').length,
    supersededFactCount: allResolved.filter((f) => f.status === 'superseded').length,
    contradictionsResolved: contradictions,
    provenanceChains,
    hits,
  };
}
