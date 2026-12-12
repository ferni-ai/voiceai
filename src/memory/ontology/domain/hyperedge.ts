/**
 * Reified n-ary event hyperedge domain model (`OntologyHyperedge`) with semantic
 * `RoleBinding[]`, emotional `affect`, live `lifecycle`, prospective `R2` `cueTrigger`,
 * `evidenceClaimIds`, and strict runtime schema parser (Section 3.4 of spec).
 *
 * Pure domain module: zero Firestore, vendor SDK, or env-flag imports.
 *
 * @module memory/ontology/domain/hyperedge
 */

import {
  ONTOLOGY_SCHEMA_VERSION,
  isIsoTimestamp,
  isOntologyDomain,
  isSensitivityTier,
  parseBeliefPosterior,
  parseBiTemporalWindow,
  parseClaimId,
  parseConceptId,
  parseEntityId,
  parseHyperedgeId,
  parseProvenanceSpan,
  parseTopicId,
  type BeliefPosterior,
  type BiTemporalWindow,
  type ClaimId,
  type ConceptId,
  type EntityId,
  type HyperedgeId,
  type OntologyDomain,
  type ProvenanceSpan,
  type SensitivityTier,
  type TopicId,
} from './primitives.js';

export const SEMANTIC_ROLES = [
  'agent',
  'patient',
  'co_participant',
  'beneficiary',
  'location',
  'organization',
  'instrument',
  'topic',
  'cause',
  'outcome',
  'affected_goal',
  'triggered_commitment',
  'condition',
] as const;
export type SemanticRole = (typeof SEMANTIC_ROLES)[number];
const SEMANTIC_ROLE_SET: ReadonlySet<string> = new Set(SEMANTIC_ROLES);
export const isSemanticRole = (value: unknown): value is SemanticRole =>
  typeof value === 'string' && SEMANTIC_ROLE_SET.has(value);

export interface RoleBinding {
  readonly role: SemanticRole;
  readonly entityId: EntityId;
  readonly note?: string;
}

export const HYPEREDGE_LIFECYCLES = [
  'planned',
  'upcoming',
  'ongoing',
  'happened',
  'cancelled',
  'postponed',
] as const;
export type HyperedgeLifecycle = (typeof HYPEREDGE_LIFECYCLES)[number];
const LIFECYCLE_SET: ReadonlySet<string> = new Set(HYPEREDGE_LIFECYCLES);
export const isHyperedgeLifecycle = (value: unknown): value is HyperedgeLifecycle =>
  typeof value === 'string' && LIFECYCLE_SET.has(value);

export interface HyperedgeAffect {
  readonly primaryEmotion: string | null;
  readonly valence: number;
  readonly intensity: number;
}

export const CUE_TRIGGER_KINDS = [
  'date_before',
  'date_after',
  'event_completed',
  'next_call',
  'place_arrival',
  'topic_mentioned',
] as const;
export type CueTriggerKind = (typeof CUE_TRIGGER_KINDS)[number];
const CUE_KIND_SET: ReadonlySet<string> = new Set(CUE_TRIGGER_KINDS);
const isCueTriggerKind = (value: unknown): value is CueTriggerKind =>
  typeof value === 'string' && CUE_KIND_SET.has(value);

export interface HyperedgeCueTrigger {
  readonly kind: CueTriggerKind;
  readonly fireAt: string | null;
  readonly leadDays?: number;
  readonly firedAt: string | null;
  readonly cancelledAt: string | null;
}

export interface OntologyHyperedge {
  readonly v: typeof ONTOLOGY_SCHEMA_VERSION;
  readonly id: HyperedgeId;
  readonly userId: string;
  readonly eventConceptId: ConceptId;
  readonly trigger: string;
  readonly summary: string;
  readonly roles: readonly RoleBinding[];
  readonly temporal: BiTemporalWindow;
  readonly lifecycle: HyperedgeLifecycle;
  readonly affect: HyperedgeAffect;
  readonly cueTrigger?: HyperedgeCueTrigger;
  readonly parentHyperedgeId: HyperedgeId | null;
  readonly causalPrevIds: readonly HyperedgeId[];
  readonly causalNextIds: readonly HyperedgeId[];
  readonly evidenceClaimIds: readonly ClaimId[];
  readonly domain: OntologyDomain;
  readonly topicIds: readonly TopicId[];
  readonly sensitivity: SensitivityTier;
  readonly belief: BeliefPosterior;
  readonly provenance: ProvenanceSpan;
  readonly embedding: readonly number[] | null;
  readonly forgottenAt: string | null;
}

type PlainObject = Record<string, unknown>;
const isPlainObject = (v: unknown): v is PlainObject =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const hasOnlyKeys = (obj: PlainObject, allowed: ReadonlySet<string>): boolean =>
  Object.keys(obj).every((k) => allowed.has(k));
const isBoundedNonEmpty = (v: unknown, maxLen: number): v is string =>
  typeof v === 'string' && v.trim().length > 0 && v.length <= maxLen;
const isFiniteInRange = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const isNullableIso = (v: unknown): v is string | null => v === null || isIsoTimestamp(v);

const ROLE_KEYS = new Set(['role', 'entityId', 'note']);
const AFFECT_KEYS = new Set(['primaryEmotion', 'valence', 'intensity']);
const CUE_KEYS = new Set(['kind', 'fireAt', 'leadDays', 'firedAt', 'cancelledAt']);
const HYPEREDGE_DOC_KEYS = new Set(
  'v userId eventConceptId trigger summary roles temporal lifecycle affect cueTrigger parentHyperedgeId causalPrevIds causalNextIds evidenceClaimIds domain topicIds sensitivity belief provenance embedding forgottenAt'.split(
    ' '
  )
);

function parseArray<T>(raw: unknown, parser: (item: unknown) => T | null): T[] | null {
  if (!Array.isArray(raw)) return null;
  const out: T[] = [];
  for (const item of raw) {
    const parsed = parser(item);
    if (parsed === null) return null;
    out.push(parsed);
  }
  return out;
}

export function parseRoleBinding(raw: unknown): RoleBinding | null {
  if (!isPlainObject(raw) || !hasOnlyKeys(raw, ROLE_KEYS)) return null;
  if (!isSemanticRole(raw.role)) return null;
  const entityId = parseEntityId(raw.entityId);
  if (!entityId) return null;
  if (raw.note !== undefined && !isBoundedNonEmpty(raw.note, 160)) return null;
  return raw.note !== undefined
    ? { role: raw.role, entityId, note: raw.note }
    : { role: raw.role, entityId };
}

export function parseHyperedgeAffect(raw: unknown): HyperedgeAffect | null {
  if (!isPlainObject(raw) || !hasOnlyKeys(raw, AFFECT_KEYS)) return null;
  const { primaryEmotion, valence, intensity } = raw;
  if (primaryEmotion !== null && !isBoundedNonEmpty(primaryEmotion, 60)) return null;
  if (!isFiniteInRange(valence, -1, 1) || !isFiniteInRange(intensity, 0, 1)) return null;
  return { primaryEmotion, valence, intensity };
}

export function parseHyperedgeCueTrigger(raw: unknown): HyperedgeCueTrigger | null {
  if (!isPlainObject(raw) || !hasOnlyKeys(raw, CUE_KEYS)) return null;
  if (!isCueTriggerKind(raw.kind)) return null;
  if (
    !isNullableIso(raw.fireAt) ||
    !isNullableIso(raw.firedAt) ||
    !isNullableIso(raw.cancelledAt)
  ) {
    return null;
  }
  if (
    raw.leadDays !== undefined &&
    (typeof raw.leadDays !== 'number' ||
      !Number.isSafeInteger(raw.leadDays) ||
      raw.leadDays < 0 ||
      raw.leadDays > 365)
  ) {
    return null;
  }
  const base: HyperedgeCueTrigger = {
    kind: raw.kind,
    fireAt: raw.fireAt,
    firedAt: raw.firedAt,
    cancelledAt: raw.cancelledAt,
  };
  return raw.leadDays !== undefined ? { ...base, leadDays: raw.leadDays } : base;
}

function parseEmbedding(raw: unknown): readonly number[] | null | undefined {
  if (raw === null) return null;
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  return raw.every((n) => typeof n === 'number' && Number.isFinite(n))
    ? (raw as readonly number[])
    : undefined;
}

function parseHyperedgeLinks(
  hyperedgeId: HyperedgeId,
  data: PlainObject
): {
  readonly parentHyperedgeId: HyperedgeId | null;
  readonly causalPrevIds: readonly HyperedgeId[];
  readonly causalNextIds: readonly HyperedgeId[];
  readonly evidenceClaimIds: readonly ClaimId[];
  readonly topicIds: readonly TopicId[];
} | null {
  const otherHyperedge = (item: unknown): HyperedgeId | null => {
    const parsed = parseHyperedgeId(item);
    return parsed && parsed !== hyperedgeId ? parsed : null;
  };
  const parentHyperedgeId =
    data.parentHyperedgeId === null ? null : otherHyperedge(data.parentHyperedgeId);
  if (data.parentHyperedgeId !== null && !parentHyperedgeId) return null;
  const causalPrevIds = parseArray(data.causalPrevIds, otherHyperedge);
  const causalNextIds = parseArray(data.causalNextIds, otherHyperedge);
  const evidenceClaimIds = parseArray(data.evidenceClaimIds, parseClaimId);
  const topicIds = parseArray(data.topicIds, parseTopicId);
  if (!causalPrevIds || !causalNextIds || !evidenceClaimIds || !topicIds) return null;
  return { parentHyperedgeId, causalPrevIds, causalNextIds, evidenceClaimIds, topicIds };
}

/** Strict runtime parser for stored `OntologyHyperedge` documents. Returns `null` on invalid data. */
export function toOntologyHyperedge(id: string, data: unknown): OntologyHyperedge | null {
  const hyperedgeId = parseHyperedgeId(id);
  if (!hyperedgeId || !isPlainObject(data) || !hasOnlyKeys(data, HYPEREDGE_DOC_KEYS)) return null;
  if (data.v !== ONTOLOGY_SCHEMA_VERSION || !isBoundedNonEmpty(data.userId, 200)) return null;
  const eventConceptId = parseConceptId(data.eventConceptId);
  if (!eventConceptId || !isBoundedNonEmpty(data.trigger, 160)) return null;
  if (!isBoundedNonEmpty(data.summary, 200) || !isHyperedgeLifecycle(data.lifecycle)) return null;

  const roles = parseArray(data.roles, parseRoleBinding);
  const temporal = parseBiTemporalWindow(data.temporal);
  const affect = parseHyperedgeAffect(data.affect);
  const links = parseHyperedgeLinks(hyperedgeId, data);
  const belief = parseBeliefPosterior(data.belief);
  const provenance = parseProvenanceSpan(data.provenance);
  const embedding = parseEmbedding(data.embedding);
  if (!roles || roles.length === 0 || !temporal || !affect || !links) return null;
  if (!isOntologyDomain(data.domain) || !isSensitivityTier(data.sensitivity)) return null;
  if (!belief || !provenance || embedding === undefined || !isNullableIso(data.forgottenAt)) {
    return null;
  }

  let cueTrigger: HyperedgeCueTrigger | undefined;
  if (data.cueTrigger !== undefined) {
    const parsedCue = parseHyperedgeCueTrigger(data.cueTrigger);
    if (!parsedCue) return null;
    cueTrigger = parsedCue;
  }

  const base: OntologyHyperedge = {
    v: ONTOLOGY_SCHEMA_VERSION,
    id: hyperedgeId,
    userId: data.userId,
    eventConceptId,
    trigger: data.trigger,
    summary: data.summary,
    roles,
    temporal,
    lifecycle: data.lifecycle,
    affect,
    ...links,
    domain: data.domain,
    sensitivity: data.sensitivity,
    belief,
    provenance,
    embedding,
    forgottenAt: data.forgottenAt,
  };
  return cueTrigger !== undefined ? { ...base, cueTrigger } : base;
}
