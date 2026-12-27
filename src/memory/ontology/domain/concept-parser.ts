/**
 * Strict runtime schema parser for stored `OntologyConcept` documents.
 *
 * Pure domain module: zero Firestore, vendor SDK, or env-flag imports.
 *
 * @module memory/ontology/domain/concept-parser
 */

import {
  isConceptLifecycle,
  isConceptRelationKind,
  isConceptScope,
  isValidConceptSlug,
  SLOT_VALUE_KINDS,
  type ConceptEntityTarget,
  type ConceptRelation,
  type ConceptStats,
  type OntologyConcept,
  type SlotSchema,
  type SlotValueKind,
} from './concept-schema.js';
import { isCoreEntityType } from './entity-hygiene.js';
import {
  ONTOLOGY_SCHEMA_VERSION,
  isIsoTimestamp,
  isOntologyDomain,
  isSensitivityTier,
  parseConceptId,
  type ConceptId,
} from './primitives.js';

const SLOT_NAME_RE = /^[a-z][a-z0-9_]{0,63}$/;
const SLOT_VALUE_KIND_SET: ReadonlySet<string> = new Set(SLOT_VALUE_KINDS);
const CONCEPT_DOC_KEYS = new Set(
  'v scope ownerUserId schemaEpoch slug displayName description coreEntityType relations slots defaultDomain defaultSensitivity prototypeEmbedding lifecycle mergedIntoConceptId splitIntoConceptIds stats createdAt updatedAt'.split(
    ' '
  )
);
const RELATION_KEYS = new Set(['kind', 'targetConceptId', 'weight']);
const SLOT_KEYS = new Set(
  'name cardinality valueKind rangeConceptId defaultDomain replaceable decayHalfLifeDays'.split(' ')
);
const STATS_KEYS = new Set([
  'instanceCount',
  'distinctCallers',
  'semanticCoherence',
  'lastObservedAt',
]);

type PlainObject = Record<string, unknown>;
const isPlainObject = (v: unknown): v is PlainObject =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const hasOnlyKeys = (obj: PlainObject, allowed: ReadonlySet<string>): boolean =>
  Object.keys(obj).every((k) => allowed.has(k));
const isFiniteInRange = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const isNonNegInt = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const isBoundedString = (v: unknown, maxLen: number): v is string =>
  typeof v === 'string' && v.trim().length > 0 && v.length <= maxLen;

function parseConceptEntityTarget(value: unknown): ConceptEntityTarget | null {
  if (value === 'event_frame' || value === 'predicate') return value;
  return isCoreEntityType(value) ? value : null;
}

function parseRelation(raw: unknown): ConceptRelation | null {
  if (!isPlainObject(raw) || !hasOnlyKeys(raw, RELATION_KEYS)) return null;
  if (!isConceptRelationKind(raw.kind)) return null;
  const targetConceptId = parseConceptId(raw.targetConceptId);
  if (!targetConceptId || !isFiniteInRange(raw.weight, 0, 1)) return null;
  return { kind: raw.kind, targetConceptId, weight: raw.weight };
}

function parseSlotSchema(raw: unknown): SlotSchema | null {
  if (!isPlainObject(raw) || !hasOnlyKeys(raw, SLOT_KEYS)) return null;
  if (typeof raw.name !== 'string' || !SLOT_NAME_RE.test(raw.name)) return null;
  if (raw.cardinality !== 'single' && raw.cardinality !== 'multi') return null;
  if (typeof raw.valueKind !== 'string' || !SLOT_VALUE_KIND_SET.has(raw.valueKind)) return null;
  const rangeConceptId = raw.rangeConceptId === null ? null : parseConceptId(raw.rangeConceptId);
  if (raw.rangeConceptId !== null && !rangeConceptId) return null;
  if (!isOntologyDomain(raw.defaultDomain) || typeof raw.replaceable !== 'boolean') return null;
  const { decayHalfLifeDays } = raw;
  if (
    decayHalfLifeDays !== null &&
    (typeof decayHalfLifeDays !== 'number' ||
      !Number.isFinite(decayHalfLifeDays) ||
      decayHalfLifeDays <= 0)
  ) {
    return null;
  }
  return {
    name: raw.name,
    cardinality: raw.cardinality,
    valueKind: raw.valueKind as SlotValueKind,
    rangeConceptId,
    defaultDomain: raw.defaultDomain,
    replaceable: raw.replaceable,
    decayHalfLifeDays,
  };
}

function parseStats(raw: unknown): ConceptStats | null {
  if (!isPlainObject(raw) || !hasOnlyKeys(raw, STATS_KEYS)) return null;
  if (!isNonNegInt(raw.instanceCount) || !isNonNegInt(raw.distinctCallers)) return null;
  if (!isFiniteInRange(raw.semanticCoherence, 0, 1) || !isIsoTimestamp(raw.lastObservedAt)) {
    return null;
  }
  return {
    instanceCount: raw.instanceCount,
    distinctCallers: raw.distinctCallers,
    semanticCoherence: raw.semanticCoherence,
    lastObservedAt: raw.lastObservedAt,
  };
}

function parseEmbedding(raw: unknown): readonly number[] | null | undefined {
  if (raw === null) return null;
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  return raw.every((n) => typeof n === 'number' && Number.isFinite(n))
    ? (raw as readonly number[])
    : undefined;
}

function parseRedirects(
  conceptId: ConceptId,
  data: PlainObject
): {
  readonly mergedIntoConceptId: ConceptId | null;
  readonly splitIntoConceptIds: readonly ConceptId[];
} | null {
  const merged =
    data.mergedIntoConceptId === null ? null : parseConceptId(data.mergedIntoConceptId);
  if (data.mergedIntoConceptId !== null && (!merged || merged === conceptId)) return null;
  if (!Array.isArray(data.splitIntoConceptIds)) return null;
  const seen = new Set<ConceptId>();
  const splitIntoConceptIds: ConceptId[] = [];
  for (const item of data.splitIntoConceptIds) {
    const parsed = parseConceptId(item);
    if (!parsed || parsed === conceptId || seen.has(parsed)) return null;
    seen.add(parsed);
    splitIntoConceptIds.push(parsed);
  }
  return { mergedIntoConceptId: merged, splitIntoConceptIds };
}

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

/** Strict runtime parser for stored `OntologyConcept` documents. Returns `null` on invalid data. */
export function toOntologyConcept(id: string, data: unknown): OntologyConcept | null {
  const conceptId = parseConceptId(id);
  if (!conceptId || !isPlainObject(data) || !hasOnlyKeys(data, CONCEPT_DOC_KEYS)) return null;
  if (data.v !== ONTOLOGY_SCHEMA_VERSION || !isConceptScope(data.scope)) return null;
  const { ownerUserId } = data;
  if (data.scope === 'user_custom') {
    if (!isBoundedString(ownerUserId, 200)) return null;
  } else if (ownerUserId !== null) {
    return null;
  }
  if (!isNonNegInt(data.schemaEpoch) || data.schemaEpoch < 1) return null;
  if (!isValidConceptSlug(data.slug) || !isBoundedString(data.displayName, 120)) return null;
  if (!isBoundedString(data.description, 320)) return null;
  const coreEntityType = parseConceptEntityTarget(data.coreEntityType);
  if (!coreEntityType || !isOntologyDomain(data.defaultDomain)) return null;
  if (!isSensitivityTier(data.defaultSensitivity) || !isConceptLifecycle(data.lifecycle)) {
    return null;
  }
  const relations = parseArray(data.relations, parseRelation);
  const slots = parseArray(data.slots, parseSlotSchema);
  const prototypeEmbedding = parseEmbedding(data.prototypeEmbedding);
  const redirects = parseRedirects(conceptId, data);
  const stats = parseStats(data.stats);
  if (!relations || !slots || prototypeEmbedding === undefined || !redirects || !stats) return null;
  if (!isIsoTimestamp(data.createdAt) || !isIsoTimestamp(data.updatedAt)) return null;

  return {
    v: ONTOLOGY_SCHEMA_VERSION,
    id: conceptId,
    scope: data.scope,
    ownerUserId,
    schemaEpoch: data.schemaEpoch,
    slug: data.slug,
    displayName: data.displayName,
    description: data.description,
    coreEntityType,
    relations,
    slots,
    defaultDomain: data.defaultDomain,
    defaultSensitivity: data.defaultSensitivity,
    prototypeEmbedding,
    lifecycle: data.lifecycle,
    ...redirects,
    stats,
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
  };
}
