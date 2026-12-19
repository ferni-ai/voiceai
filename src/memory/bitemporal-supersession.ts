/**
 * Bi-Temporal Memory Supersession & Provenance Engine.
 *
 * Pure deterministic fact ledger supporting explicit validity intervals
 * (`validFromMs` / `validToMs`), system recording time (`recordedAtMs`),
 * authority-weighted contradiction supersession, point-in-time `asOfMs`
 * time-travel queries, and hybrid lexical + provenance + temporal-decay ranking.
 *
 * @module memory/bitemporal-supersession
 */

export type FactProvenance = 'user_explicit' | 'tool_verified' | 'inferred' | 'imported';

export interface BiTemporalFact {
  readonly factId: string;
  readonly entity: string;
  readonly attribute: string;
  readonly value: string;
  readonly provenance: FactProvenance;
  readonly confidence: number;
  readonly validFromMs: number;
  readonly validToMs: number | null;
  readonly recordedAtMs: number;
  readonly supersededBy?: string;
}

export interface IncomingFactInput {
  readonly factId: string;
  readonly entity: string;
  readonly attribute: string;
  readonly value: string;
  readonly provenance: FactProvenance;
  readonly confidence: number;
  readonly validFromMs: number;
  readonly recordedAtMs: number;
}

export interface BiTemporalQuery {
  readonly text: string;
  readonly asOfMs: number;
  readonly entity?: string;
  readonly limit?: number;
}

interface RankedBiTemporalFact {
  readonly fact: BiTemporalFact;
  readonly score: number;
  readonly lexicalOverlap: number;
  readonly temporalWeight: number;
  readonly provenanceWeight: number;
}

interface UpsertBiTemporalResult {
  readonly facts: readonly BiTemporalFact[];
  readonly outcome: 'inserted' | 'reinforced' | 'superseded' | 'contradiction_held';
  readonly supersededFactIds: readonly string[];
  readonly activeFactId: string;
}

const PROVENANCE_AUTHORITY: Readonly<Record<FactProvenance, number>> = {
  user_explicit: 1.0,
  tool_verified: 0.9,
  inferred: 0.65,
  imported: 0.6,
};

const HALF_LIFE_MS = 30 * 24 * 60 * 60 * 1000;

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

function round4(v: number): number {
  return Math.round(v * 10_000) / 10_000;
}

function normKey(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, ' ');
}

function tokenize(text: string): Set<string> {
  const parts = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
  return new Set(parts);
}

function authorityScore(provenance: FactProvenance, confidence: number): number {
  return PROVENANCE_AUTHORITY[provenance] * clamp01(confidence);
}

/**
 * Upsert an incoming fact into a bi-temporal ledger, reinforcing matching active
 * claims or superseding contradicting active claims when incoming provenance
 * authority meets or exceeds the existing truth.
 */
export function upsertBiTemporalFact(
  ledger: readonly BiTemporalFact[],
  incoming: IncomingFactInput
): UpsertBiTemporalResult {
  const entKey = normKey(incoming.entity);
  const attrKey = normKey(incoming.attribute);
  const valKey = normKey(incoming.value);
  const incomingConf = clamp01(incoming.confidence);
  const incomingAuth = authorityScore(incoming.provenance, incomingConf);

  const nextFacts = ledger.map((f) => ({ ...f }));
  const matchingActiveIndices: number[] = [];

  for (let i = 0; i < nextFacts.length; i++) {
    const f = nextFacts[i];
    if (f.validToMs === null && normKey(f.entity) === entKey && normKey(f.attribute) === attrKey) {
      matchingActiveIndices.push(i);
    }
  }

  for (const idx of matchingActiveIndices) {
    const existing = nextFacts[idx];
    if (normKey(existing.value) === valKey) {
      const boosted = round4(Math.min(1, Math.max(existing.confidence, incomingConf) + 0.05));
      const bestProvenance =
        PROVENANCE_AUTHORITY[incoming.provenance] >= PROVENANCE_AUTHORITY[existing.provenance]
          ? incoming.provenance
          : existing.provenance;
      nextFacts[idx] = {
        ...existing,
        confidence: boosted,
        provenance: bestProvenance,
        recordedAtMs: Math.max(existing.recordedAtMs, incoming.recordedAtMs),
      };
      return {
        facts: nextFacts,
        outcome: 'reinforced',
        supersededFactIds: [],
        activeFactId: existing.factId,
      };
    }
  }

  const supersededIds: string[] = [];
  for (const idx of matchingActiveIndices) {
    const existing = nextFacts[idx];
    const existingAuth = authorityScore(existing.provenance, existing.confidence);
    const explicitUserOverride =
      incoming.provenance === 'user_explicit' && incoming.validFromMs >= existing.validFromMs;

    if (!explicitUserOverride && incomingAuth < existingAuth) {
      return {
        facts: nextFacts,
        outcome: 'contradiction_held',
        supersededFactIds: [],
        activeFactId: existing.factId,
      };
    }

    nextFacts[idx] = {
      ...existing,
      validToMs: Math.max(existing.validFromMs, incoming.validFromMs),
      supersededBy: incoming.factId,
    };
    supersededIds.push(existing.factId);
  }

  const inserted: BiTemporalFact = {
    factId: incoming.factId,
    entity: incoming.entity.trim(),
    attribute: incoming.attribute.trim(),
    value: incoming.value.trim(),
    provenance: incoming.provenance,
    confidence: round4(incomingConf),
    validFromMs: incoming.validFromMs,
    validToMs: null,
    recordedAtMs: incoming.recordedAtMs,
  };
  nextFacts.push(inserted);

  return {
    facts: nextFacts,
    outcome: supersededIds.length > 0 ? 'superseded' : 'inserted',
    supersededFactIds: supersededIds,
    activeFactId: inserted.factId,
  };
}

/**
 * Retrieve facts valid at `query.asOfMs`, ranked by hybrid lexical overlap,
 * provenance authority, and exponential temporal recency decay.
 */
export function queryBiTemporalFacts(
  ledger: readonly BiTemporalFact[],
  query: BiTemporalQuery
): RankedBiTemporalFact[] {
  const queryTokens = tokenize(query.text);
  const entityFilter = query.entity ? normKey(query.entity) : null;
  const limit = Math.max(1, Math.min(50, query.limit ?? 10));

  const ranked: RankedBiTemporalFact[] = [];
  for (const fact of ledger) {
    if (fact.validFromMs > query.asOfMs) continue;
    if (fact.validToMs !== null && fact.validToMs <= query.asOfMs) continue;
    if (entityFilter !== null && normKey(fact.entity) !== entityFilter) continue;

    const factTokens = tokenize(`${fact.entity} ${fact.attribute} ${fact.value}`);
    let hits = 0;
    for (const tok of queryTokens) {
      if (factTokens.has(tok)) hits++;
    }
    const lexicalOverlap = queryTokens.size === 0 ? 1 : hits / queryTokens.size;
    if (queryTokens.size > 0 && hits === 0) continue;

    const ageMs = Math.max(0, query.asOfMs - fact.validFromMs);
    const temporalWeight = Math.pow(0.5, ageMs / HALF_LIFE_MS);
    const provenanceWeight = authorityScore(fact.provenance, fact.confidence);
    const score = round4(0.5 * lexicalOverlap + 0.3 * provenanceWeight + 0.2 * temporalWeight);

    ranked.push({
      fact,
      score,
      lexicalOverlap: round4(lexicalOverlap),
      temporalWeight: round4(temporalWeight),
      provenanceWeight: round4(provenanceWeight),
    });
  }

  ranked.sort((a, b) => b.score - a.score || b.fact.validFromMs - a.fact.validFromMs);
  return ranked.slice(0, limit);
}
