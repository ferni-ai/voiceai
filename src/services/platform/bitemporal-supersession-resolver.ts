/**
 * Bi-Temporal Memory Contradiction & Supersession Resolver.
 *
 * Resolves conflicting episodic/semantic facts sharing a (subject, predicate) key
 * using explicit validFrom/validTo intervals, provenance authority, and confidence
 * scoring so stale facts are cleanly closed (`validTo = incoming.validFrom`) and
 * linked via atomic supersession chains instead of leaking contradictions into prompts.
 *
 * @module services/platform/bitemporal-supersession-resolver
 */

export type FactProvenance =
  'user_explicit' | 'verified_integration' | 'conversation_inferred' | 'background_import';

export interface BiTemporalFact {
  readonly id: string;
  readonly subject: string;
  readonly predicate: string;
  readonly value: string;
  readonly validFromMs: number;
  readonly validToMs: number | null;
  readonly recordedAtMs: number;
  readonly confidence: number;
  readonly provenance: FactProvenance;
  readonly supersededById?: string;
}

interface SupersessionEdge {
  readonly previousFactId: string;
  readonly supersedingFactId: string;
  readonly closedAtMs: number;
  readonly reason: 'newer_valid_from' | 'higher_provenance' | 'higher_confidence';
}

export interface BiTemporalResolutionReport {
  readonly activeFacts: readonly BiTemporalFact[];
  readonly supersededFacts: readonly BiTemporalFact[];
  readonly supersessionEdges: readonly SupersessionEdge[];
  readonly conflictGroupsResolved: number;
}

const PROVENANCE_RANK: Record<FactProvenance, number> = {
  user_explicit: 4,
  verified_integration: 3,
  conversation_inferred: 2,
  background_import: 1,
};

function factKey(fact: BiTemporalFact): string {
  return `${fact.subject.trim().toLowerCase()}::${fact.predicate.trim().toLowerCase()}`;
}

function normalizeValue(value: string): string {
  return value.trim().toLowerCase();
}

function compareWinner(
  current: BiTemporalFact,
  candidate: BiTemporalFact
): { winner: BiTemporalFact; loser: BiTemporalFact; reason: SupersessionEdge['reason'] } {
  if (candidate.validFromMs !== current.validFromMs) {
    return candidate.validFromMs > current.validFromMs
      ? { winner: candidate, loser: current, reason: 'newer_valid_from' }
      : { winner: current, loser: candidate, reason: 'newer_valid_from' };
  }

  const candRank = PROVENANCE_RANK[candidate.provenance];
  const curRank = PROVENANCE_RANK[current.provenance];
  if (candRank !== curRank) {
    return candRank > curRank
      ? { winner: candidate, loser: current, reason: 'higher_provenance' }
      : { winner: current, loser: candidate, reason: 'higher_provenance' };
  }

  return candidate.confidence >= current.confidence
    ? { winner: candidate, loser: current, reason: 'higher_confidence' }
    : { winner: current, loser: candidate, reason: 'higher_confidence' };
}

function resolveGroup(
  facts: readonly BiTemporalFact[],
  asOfMs: number
): {
  active: BiTemporalFact | null;
  superseded: BiTemporalFact[];
  edges: SupersessionEdge[];
  hadConflict: boolean;
} {
  const candidates = facts
    .filter((f) => f.validFromMs <= asOfMs && (f.validToMs === null || f.validToMs > asOfMs))
    .sort((a, b) => a.validFromMs - b.validFromMs || a.recordedAtMs - b.recordedAtMs);

  if (candidates.length === 0) {
    return { active: null, superseded: [], edges: [], hadConflict: false };
  }

  let active = candidates[0];
  const superseded: BiTemporalFact[] = [];
  const edges: SupersessionEdge[] = [];
  let hadConflict = false;

  for (let i = 1; i < candidates.length; i++) {
    const next = candidates[i];

    if (normalizeValue(next.value) !== normalizeValue(active.value)) {
      hadConflict = true;
    }

    const { winner, loser, reason } = compareWinner(active, next);
    const closedAtMs = Math.max(loser.validFromMs, winner.validFromMs);
    superseded.push({ ...loser, validToMs: closedAtMs, supersededById: winner.id });
    edges.push({
      previousFactId: loser.id,
      supersedingFactId: winner.id,
      closedAtMs,
      reason,
    });
    active = winner;
  }

  return { active: active ?? null, superseded, edges, hadConflict };
}

export function resolveBiTemporalFacts(
  facts: readonly BiTemporalFact[],
  asOfMs: number = Date.now()
): BiTemporalResolutionReport {
  const groups = new Map<string, BiTemporalFact[]>();
  for (const fact of facts) {
    const key = factKey(fact);
    const list = groups.get(key) ?? [];
    list.push(fact);
    groups.set(key, list);
  }

  const activeFacts: BiTemporalFact[] = [];
  const supersededFacts: BiTemporalFact[] = [];
  const supersessionEdges: SupersessionEdge[] = [];
  let conflictGroupsResolved = 0;

  for (const [, groupFacts] of [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const result = resolveGroup(groupFacts, asOfMs);
    if (result.active) activeFacts.push(result.active);
    supersededFacts.push(...result.superseded);
    supersessionEdges.push(...result.edges);
    if (result.hadConflict) conflictGroupsResolved++;
  }

  return { activeFacts, supersededFacts, supersessionEdges, conflictGroupsResolved };
}
