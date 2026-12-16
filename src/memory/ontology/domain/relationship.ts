/**
 * Typed binary edge (`OntologyEdge`, indexed across 5 views: entity, temporal,
 * causal, semantic, volitional) and re-exported n-ary event hyperedge
 * (`OntologyHyperedge`) domain models with strict runtime parsers (Section 3.4).
 *
 * Pure domain module: zero Firestore, vendor SDK, or env-flag imports.
 *
 * @module memory/ontology/domain/relationship
 */

import {
  ONTOLOGY_SCHEMA_VERSION,
  isIsoTimestamp,
  isOntologyDomain,
  isSensitivityTier,
  parseBeliefPosterior,
  parseBiTemporalWindow,
  parseClaimId,
  parseEdgeId,
  parseEntityId,
  parseProvenanceSpan,
  type BeliefPosterior,
  type BiTemporalWindow,
  type ClaimId,
  type EdgeId,
  type EntityId,
  type OntologyDomain,
  type ProvenanceSpan,
  type SensitivityTier,
} from './primitives.js';

export * from './hyperedge.js';

export const BINARY_PREDICATES = [
  // Social & Structural
  'family_of',
  'friend_of',
  'partner_of',
  'colleague_of',
  'reports_to',
  'manages',
  'mentors',
  'cares_for',
  'knows',
  'works_at',
  'works_on',
  'lives_in',
  'located_at',
  'member_of',
  'part_of',
  'owns',
  // Temporal & Narrative
  'preceded_by',
  'followed_by',
  'subevent_of',
  'co_occurs_with',
  // Causal & Counterfactual
  'causes',
  'enables',
  'blocks',
  'aggravates',
  'mitigates',
  'correlates_with',
  // BDI Volitional
  'motivated_by',
  'commits_to',
  'advances',
  'conflicts_with',
  'depends_on',
  'prefers',
  'avoids',
  'practices',
  'accountable_to',
  // Affective & Epistemic
  'feels_about',
  'triggers',
  'supports_claim',
  'contradicts_claim',
  'analogous_to',
] as const;
export type BinaryPredicate = (typeof BINARY_PREDICATES)[number];
const PREDICATE_SET: ReadonlySet<string> = new Set(BINARY_PREDICATES);
export const isBinaryPredicate = (value: unknown): value is BinaryPredicate =>
  typeof value === 'string' && PREDICATE_SET.has(value);

export const GRAPH_VIEWS = ['entity', 'temporal', 'causal', 'semantic', 'volitional'] as const;
export type GraphView = (typeof GRAPH_VIEWS)[number];
const GRAPH_VIEW_SET: ReadonlySet<string> = new Set(GRAPH_VIEWS);
export const isGraphView = (value: unknown): value is GraphView =>
  typeof value === 'string' && GRAPH_VIEW_SET.has(value);

const TEMPORAL_PREDICATES: ReadonlySet<BinaryPredicate> = new Set([
  'preceded_by',
  'followed_by',
  'subevent_of',
  'co_occurs_with',
]);
const CAUSAL_PREDICATES: ReadonlySet<BinaryPredicate> = new Set([
  'causes',
  'enables',
  'blocks',
  'aggravates',
  'mitigates',
  'correlates_with',
]);
const VOLITIONAL_PREDICATES: ReadonlySet<BinaryPredicate> = new Set([
  'motivated_by',
  'commits_to',
  'advances',
  'conflicts_with',
  'depends_on',
  'prefers',
  'avoids',
  'practices',
  'accountable_to',
]);
const SEMANTIC_PREDICATES: ReadonlySet<BinaryPredicate> = new Set([
  'feels_about',
  'triggers',
  'supports_claim',
  'contradicts_claim',
  'analogous_to',
]);

/** Returns canonical default MAGMA+BDI views for a given binary predicate. */
export function defaultViewsForPredicate(predicate: BinaryPredicate): readonly GraphView[] {
  if (TEMPORAL_PREDICATES.has(predicate)) return ['temporal', 'entity'];
  if (CAUSAL_PREDICATES.has(predicate)) return ['causal', 'entity'];
  if (VOLITIONAL_PREDICATES.has(predicate)) return ['volitional', 'entity'];
  if (SEMANTIC_PREDICATES.has(predicate)) return ['semantic', 'entity'];
  return ['entity'];
}

export interface EdgeCausalMeta {
  readonly mechanism: string;
  readonly lagHours: number | null;
  readonly modifiableByCaller: boolean;
  readonly evidenceCount: number;
}

export interface OntologyEdge {
  readonly v: typeof ONTOLOGY_SCHEMA_VERSION;
  readonly id: EdgeId;
  readonly userId: string;
  readonly sourceId: EntityId;
  readonly targetId: EntityId;
  readonly predicate: BinaryPredicate;
  readonly qualifier: string | null;
  readonly views: readonly GraphView[];
  readonly temporal: BiTemporalWindow;
  readonly strength: number;
  readonly belief: BeliefPosterior;
  readonly valence: number;
  readonly causalMeta?: EdgeCausalMeta;
  readonly domain: OntologyDomain;
  readonly sensitivity: SensitivityTier;
  readonly supportingClaimIds: readonly ClaimId[];
  readonly provenance: ProvenanceSpan;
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

const CAUSAL_META_KEYS = new Set(['mechanism', 'lagHours', 'modifiableByCaller', 'evidenceCount']);
const EDGE_DOC_KEYS = new Set(
  'v userId sourceId targetId predicate qualifier views temporal strength belief valence causalMeta domain sensitivity supportingClaimIds provenance forgottenAt'.split(
    ' '
  )
);

export function parseEdgeCausalMeta(raw: unknown): EdgeCausalMeta | null {
  if (!isPlainObject(raw) || !hasOnlyKeys(raw, CAUSAL_META_KEYS)) return null;
  if (!isBoundedNonEmpty(raw.mechanism, 160)) return null;
  if (
    raw.lagHours !== null &&
    (typeof raw.lagHours !== 'number' || !Number.isFinite(raw.lagHours) || raw.lagHours < 0)
  ) {
    return null;
  }
  if (typeof raw.modifiableByCaller !== 'boolean') return null;
  if (
    typeof raw.evidenceCount !== 'number' ||
    !Number.isSafeInteger(raw.evidenceCount) ||
    raw.evidenceCount < 0
  ) {
    return null;
  }
  return {
    mechanism: raw.mechanism,
    lagHours: raw.lagHours,
    modifiableByCaller: raw.modifiableByCaller,
    evidenceCount: raw.evidenceCount,
  };
}

function parseViews(raw: unknown): readonly GraphView[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const seen = new Set<GraphView>();
  for (const item of raw) {
    if (!isGraphView(item) || seen.has(item)) return null;
    seen.add(item);
  }
  return [...seen];
}

function parseClaimIds(raw: unknown): readonly ClaimId[] | null {
  if (!Array.isArray(raw)) return null;
  const out: ClaimId[] = [];
  for (const item of raw) {
    const id = parseClaimId(item);
    if (!id) return null;
    out.push(id);
  }
  return out;
}

/** Strict runtime parser for stored `OntologyEdge` documents. Returns `null` on invalid data. */
export function toOntologyEdge(id: string, data: unknown): OntologyEdge | null {
  const edgeId = parseEdgeId(id);
  if (!edgeId || !isPlainObject(data) || !hasOnlyKeys(data, EDGE_DOC_KEYS)) return null;
  if (data.v !== ONTOLOGY_SCHEMA_VERSION || !isBoundedNonEmpty(data.userId, 200)) return null;

  const sourceId = parseEntityId(data.sourceId);
  const targetId = parseEntityId(data.targetId);
  if (!sourceId || !targetId || !isBinaryPredicate(data.predicate)) return null;
  if (data.qualifier !== null && !isBoundedNonEmpty(data.qualifier, 160)) return null;

  const views = parseViews(data.views);
  const temporal = parseBiTemporalWindow(data.temporal);
  const belief = parseBeliefPosterior(data.belief);
  const supportingClaimIds = parseClaimIds(data.supportingClaimIds);
  const provenance = parseProvenanceSpan(data.provenance);
  if (!views || !temporal || !belief || !supportingClaimIds || !provenance) return null;
  if (!isFiniteInRange(data.strength, 0, 1) || !isFiniteInRange(data.valence, -1, 1)) return null;
  if (!isOntologyDomain(data.domain) || !isSensitivityTier(data.sensitivity)) return null;
  if (!isNullableIso(data.forgottenAt)) return null;

  let causalMeta: EdgeCausalMeta | undefined;
  if (data.causalMeta !== undefined) {
    const parsedMeta = parseEdgeCausalMeta(data.causalMeta);
    if (!parsedMeta) return null;
    causalMeta = parsedMeta;
  }

  const base: OntologyEdge = {
    v: ONTOLOGY_SCHEMA_VERSION,
    id: edgeId,
    userId: data.userId,
    sourceId,
    targetId,
    predicate: data.predicate,
    qualifier: data.qualifier,
    views,
    temporal,
    strength: data.strength,
    belief,
    valence: data.valence,
    domain: data.domain,
    sensitivity: data.sensitivity,
    supportingClaimIds,
    provenance,
    forgottenAt: data.forgottenAt,
  };
  return causalMeta !== undefined ? { ...base, causalMeta } : base;
}
