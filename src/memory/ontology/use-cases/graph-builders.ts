/**
 * Pure deterministic ID derivation, record builders, and forget-cascade transforms
 * for OntologyEdge, OntologyHyperedge, and OntologyTopic.
 *
 * Zero I/O, zero Firestore imports, zero logging (memory-purity invariant).
 *
 * @module memory/ontology/use-cases/graph-builders
 */

import { createHash } from 'node:crypto';
import {
  ONTOLOGY_SCHEMA_VERSION,
  asEdgeId,
  asHyperedgeId,
  asTopicId,
  type BeliefPosterior,
  type BiTemporalWindow,
  type ClaimId,
  type ConceptId,
  type EdgeId,
  type EntityId,
  type HyperedgeId,
  type OntologyDomain,
  type ProvenanceSpan,
  type SensitivityTier,
  type TopicId,
} from '../domain/primitives.js';
import {
  defaultViewsForPredicate,
  toOntologyEdge,
  toOntologyHyperedge,
  type BinaryPredicate,
  type EdgeCausalMeta,
  type GraphView,
  type HyperedgeAffect,
  type HyperedgeCueTrigger,
  type HyperedgeLifecycle,
  type OntologyEdge,
  type OntologyHyperedge,
  type RoleBinding,
} from '../domain/relationship.js';
import {
  createDefaultCallerAvoidance,
  createDefaultTopicSalience,
  normalizeTopicSlug,
  toOntologyTopic,
  type CallerAvoidance,
  type OntologyTopic,
  type TopicSalience,
} from '../domain/topic.js';

export function shortOntologyHash(seed: string): string {
  return createHash('sha256').update(seed).digest('hex').slice(0, 20);
}

export function dedupeIds<T extends string>(items: readonly T[]): T[] {
  return [...new Set(items)];
}

export function deriveEdgeId(
  sourceId: EntityId,
  predicate: BinaryPredicate,
  targetId: EntityId,
  qualifier: string | null = null
): EdgeId {
  return asEdgeId(
    `edg_${shortOntologyHash(`${sourceId}|${predicate}|${targetId}|${qualifier ?? ''}`)}`
  );
}

export function deriveHyperedgeId(
  eventConceptId: ConceptId,
  trigger: string,
  anchorIso: string
): HyperedgeId {
  return asHyperedgeId(
    `hyp_${shortOntologyHash(`${eventConceptId}|${trigger.toLowerCase()}|${anchorIso}`)}`
  );
}

export function deriveTopicId(domain: OntologyDomain, slug: string): TopicId {
  return asTopicId(`top_${shortOntologyHash(`${domain}|${slug}`)}`);
}

export interface UpsertEdgeInput {
  readonly id?: EdgeId;
  readonly sourceId: EntityId;
  readonly targetId: EntityId;
  readonly predicate: BinaryPredicate;
  readonly qualifier?: string | null;
  readonly views?: readonly GraphView[];
  readonly temporal: BiTemporalWindow;
  readonly strength: number;
  readonly belief: BeliefPosterior;
  readonly valence: number;
  readonly causalMeta?: EdgeCausalMeta;
  readonly domain: OntologyDomain;
  readonly sensitivity?: SensitivityTier;
  readonly supportingClaimIds: readonly ClaimId[];
  readonly provenance: ProvenanceSpan;
}

export interface UpsertHyperedgeInput {
  readonly id?: HyperedgeId;
  readonly eventConceptId: ConceptId;
  readonly trigger: string;
  readonly summary: string;
  readonly roles: readonly RoleBinding[];
  readonly temporal: BiTemporalWindow;
  readonly lifecycle: HyperedgeLifecycle;
  readonly affect: HyperedgeAffect;
  readonly cueTrigger?: HyperedgeCueTrigger;
  readonly parentHyperedgeId?: HyperedgeId | null;
  readonly causalPrevIds?: readonly HyperedgeId[];
  readonly causalNextIds?: readonly HyperedgeId[];
  readonly evidenceClaimIds: readonly ClaimId[];
  readonly domain: OntologyDomain;
  readonly topicIds?: readonly TopicId[];
  readonly sensitivity?: SensitivityTier;
  readonly belief: BeliefPosterior;
  readonly provenance: ProvenanceSpan;
  readonly embedding?: readonly number[] | null;
}

export interface UpsertTopicInput {
  readonly id?: TopicId;
  readonly slug: string;
  readonly label: string;
  readonly parentTopicId?: TopicId | null;
  readonly domain: OntologyDomain;
  readonly sensitivity?: SensitivityTier;
  readonly salience?: Partial<TopicSalience>;
  readonly callerAvoidance?: CallerAvoidance;
  readonly at?: Date;
}

export function buildEdge(
  userId: string,
  id: EdgeId,
  input: UpsertEdgeInput,
  existing: OntologyEdge | null
): OntologyEdge | null {
  const incomingViews =
    input.views && input.views.length > 0
      ? dedupeIds(input.views)
      : [...defaultViewsForPredicate(input.predicate)];
  const views = existing ? dedupeIds([...existing.views, ...incomingViews]) : incomingViews;
  const supportingClaimIds = existing
    ? dedupeIds([...existing.supportingClaimIds, ...input.supportingClaimIds])
    : dedupeIds(input.supportingClaimIds);
  const causalMeta = input.causalMeta ?? existing?.causalMeta;
  const payload: Record<string, unknown> = {
    v: ONTOLOGY_SCHEMA_VERSION,
    userId,
    sourceId: input.sourceId,
    targetId: input.targetId,
    predicate: input.predicate,
    qualifier: input.qualifier ?? null,
    views,
    temporal: input.temporal,
    strength: input.strength,
    belief: input.belief,
    valence: input.valence,
    domain: input.domain,
    sensitivity: input.sensitivity ?? existing?.sensitivity ?? 'ordinary',
    supportingClaimIds,
    provenance: input.provenance,
    forgottenAt: null,
  };
  if (causalMeta !== undefined) payload.causalMeta = causalMeta;
  return toOntologyEdge(id, payload);
}

export function buildHyperedge(
  userId: string,
  id: HyperedgeId,
  input: UpsertHyperedgeInput,
  existing: OntologyHyperedge | null
): OntologyHyperedge | null {
  const evidenceClaimIds = existing
    ? dedupeIds([...existing.evidenceClaimIds, ...input.evidenceClaimIds])
    : dedupeIds(input.evidenceClaimIds);
  const topicIds = existing
    ? dedupeIds([...existing.topicIds, ...(input.topicIds ?? [])])
    : dedupeIds(input.topicIds ?? []);
  const cueTrigger = input.cueTrigger ?? existing?.cueTrigger;
  const payload: Record<string, unknown> = {
    v: ONTOLOGY_SCHEMA_VERSION,
    userId,
    eventConceptId: input.eventConceptId,
    trigger: input.trigger,
    summary: input.summary,
    roles: input.roles,
    temporal: input.temporal,
    lifecycle: input.lifecycle,
    affect: input.affect,
    parentHyperedgeId: input.parentHyperedgeId ?? existing?.parentHyperedgeId ?? null,
    causalPrevIds: dedupeIds([...(existing?.causalPrevIds ?? []), ...(input.causalPrevIds ?? [])]),
    causalNextIds: dedupeIds([...(existing?.causalNextIds ?? []), ...(input.causalNextIds ?? [])]),
    evidenceClaimIds,
    domain: input.domain,
    topicIds,
    sensitivity: input.sensitivity ?? existing?.sensitivity ?? 'ordinary',
    belief: input.belief,
    provenance: input.provenance,
    embedding: input.embedding !== undefined ? input.embedding : (existing?.embedding ?? null),
    forgottenAt: null,
  };
  if (cueTrigger !== undefined) payload.cueTrigger = cueTrigger;
  return toOntologyHyperedge(id, payload);
}

export function buildTopic(
  userId: string,
  id: TopicId,
  input: UpsertTopicInput,
  existing: OntologyTopic | null,
  nowIso: string
): OntologyTopic | null {
  const slug = normalizeTopicSlug(input.slug);
  if (!slug) return null;
  const baseSalience = existing?.salience ?? createDefaultTopicSalience(nowIso);
  const salience: TopicSalience = {
    score: input.salience?.score ?? baseSalience.score,
    velocity: input.salience?.velocity ?? baseSalience.velocity,
    halfLifeDays: input.salience?.halfLifeDays ?? baseSalience.halfLifeDays,
    callsMentioned10:
      input.salience?.callsMentioned10 ??
      (existing ? existing.salience.callsMentioned10 + 1 : baseSalience.callsMentioned10),
    lastMentionedAt: input.salience?.lastMentionedAt ?? nowIso,
  };
  return toOntologyTopic(id, {
    v: ONTOLOGY_SCHEMA_VERSION,
    userId,
    slug,
    label: input.label.trim(),
    parentTopicId:
      input.parentTopicId !== undefined ? input.parentTopicId : (existing?.parentTopicId ?? null),
    domain: input.domain,
    sensitivity: input.sensitivity ?? existing?.sensitivity ?? 'ordinary',
    salience,
    callerAvoidance:
      input.callerAvoidance ?? existing?.callerAvoidance ?? createDefaultCallerAvoidance(),
    forgottenAt: null,
  });
}

export function markEdgeForgotten(edge: OntologyEdge, nowIso: string): OntologyEdge | null {
  const { id, ...rest } = edge;
  return toOntologyEdge(id, {
    ...rest,
    provenance: { ...edge.provenance, quotePreview: null },
    forgottenAt: nowIso,
  });
}

export function markHyperedgeForgotten(
  hyperedge: OntologyHyperedge,
  nowIso: string
): OntologyHyperedge | null {
  const { id, ...rest } = hyperedge;
  return toOntologyHyperedge(id, {
    ...rest,
    provenance: { ...hyperedge.provenance, quotePreview: null },
    embedding: null,
    forgottenAt: nowIso,
  });
}
