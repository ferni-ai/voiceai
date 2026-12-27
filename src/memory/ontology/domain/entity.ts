/**
 * OntologyEntity domain model and strict runtime schema parser.
 * Re-exports 10 CoreEntityTypes, junk-entity guard (#1920), persona firewall (#4799),
 * and Unicode-safe entity key resolution (C2) from `./entity-hygiene.js`.
 *
 * Pure domain module: zero Firestore, vendor SDK, or env-flag imports.
 *
 * @module memory/ontology/domain/entity
 */

import {
  MAX_ENTITY_NAME_LENGTH,
  entityRejectionReason,
  isCoreEntityType,
  type CoreEntityType,
} from './entity-hygiene.js';
import {
  ONTOLOGY_SCHEMA_VERSION,
  isIsoTimestamp,
  isOntologyDomain,
  isSensitivityTier,
  parseConceptId,
  parseEntityId,
  parseExternalUriLink,
  parseOpenLabel,
  parseSalienceState,
  type ConceptId,
  type EntityId,
  type ExternalUriLink,
  type OntologyDomain,
  type OpenLabel,
  type SalienceState,
  type SensitivityTier,
} from './primitives.js';

export * from './entity-hygiene.js';

export interface OntologyEntity {
  readonly v: typeof ONTOLOGY_SCHEMA_VERSION;
  readonly id: EntityId;
  readonly userId: string;
  readonly type: CoreEntityType;
  readonly canonicalKey: string;
  readonly canonicalName: string;
  readonly aliases: readonly string[];
  readonly searchTokens: readonly string[];
  readonly conceptIds: readonly ConceptId[];
  readonly openLabels: readonly OpenLabel[];
  readonly domains: readonly OntologyDomain[];
  readonly sensitivity: SensitivityTier;
  readonly externalUris: readonly ExternalUriLink[];
  readonly embedding: readonly number[] | null;
  readonly salience: SalienceState;
  readonly mergedIntoId: EntityId | null;
  readonly mergedFromIds: readonly EntityId[];
  readonly sourceRefs: readonly string[];
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly forgottenAt: string | null;
}

type PlainObject = Record<string, unknown>;
const isPlainObject = (v: unknown): v is PlainObject =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const ENTITY_DOC_KEYS = new Set(
  'v userId type canonicalKey canonicalName aliases searchTokens conceptIds openLabels domains sensitivity externalUris embedding salience mergedIntoId mergedFromIds sourceRefs createdAt updatedAt forgottenAt'.split(
    ' '
  )
);
const isStringArray = (v: unknown, maxLen?: number): v is string[] =>
  Array.isArray(v) &&
  v.every(
    (item) =>
      typeof item === 'string' &&
      item.trim().length > 0 &&
      (maxLen === undefined || item.length <= maxLen)
  );
const isBoundedNonEmptyString = (v: unknown, maxLen: number): v is string =>
  typeof v === 'string' && v.trim().length > 0 && v.length <= maxLen;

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

function parseEmbedding(raw: unknown): readonly number[] | null | undefined {
  if (raw === null) return null;
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  return raw.every((n) => typeof n === 'number' && Number.isFinite(n))
    ? (raw as readonly number[])
    : undefined;
}

function parseEntityIdentityFields(data: PlainObject): {
  readonly userId: string;
  readonly type: CoreEntityType;
  readonly canonicalKey: string;
  readonly canonicalName: string;
  readonly aliases: readonly string[];
  readonly searchTokens: readonly string[];
} | null {
  if (data.v !== ONTOLOGY_SCHEMA_VERSION || !isBoundedNonEmptyString(data.userId, 200)) return null;
  if (!isCoreEntityType(data.type)) return null;
  if (!isBoundedNonEmptyString(data.canonicalKey, 200)) return null;
  if (!isBoundedNonEmptyString(data.canonicalName, MAX_ENTITY_NAME_LENGTH)) return null;
  if (entityRejectionReason(data.canonicalName, data.type, { statedRelation: 'friend' }) !== null) {
    return null;
  }
  if (!isStringArray(data.aliases, MAX_ENTITY_NAME_LENGTH)) return null;
  if (!isStringArray(data.searchTokens, MAX_ENTITY_NAME_LENGTH)) return null;
  return {
    userId: data.userId,
    type: data.type,
    canonicalKey: data.canonicalKey,
    canonicalName: data.canonicalName,
    aliases: data.aliases,
    searchTokens: data.searchTokens,
  };
}

function parseEntityLifecycleFields(
  entityId: EntityId,
  data: PlainObject
): {
  readonly mergedIntoId: EntityId | null;
  readonly sourceRefs: readonly string[];
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly forgottenAt: string | null;
} | null {
  const { sourceRefs, createdAt, updatedAt, forgottenAt } = data;
  const mergedIntoId = data.mergedIntoId === null ? null : parseEntityId(data.mergedIntoId);
  if (data.mergedIntoId !== null && (!mergedIntoId || mergedIntoId === entityId)) return null;
  if (!isStringArray(sourceRefs, 300)) return null;
  if (!isIsoTimestamp(createdAt) || !isIsoTimestamp(updatedAt)) return null;
  if (forgottenAt !== null && !isIsoTimestamp(forgottenAt)) return null;
  return { mergedIntoId, sourceRefs, createdAt, updatedAt, forgottenAt };
}

function parseEntityCollections(
  entityId: EntityId,
  data: PlainObject
): {
  readonly conceptIds: readonly ConceptId[];
  readonly openLabels: readonly OpenLabel[];
  readonly externalUris: readonly ExternalUriLink[];
  readonly mergedFromIds: readonly EntityId[];
  readonly domains: readonly OntologyDomain[];
} | null {
  const conceptIds = parseArray<ConceptId>(data.conceptIds, parseConceptId);
  const openLabels = parseArray<OpenLabel>(data.openLabels, parseOpenLabel);
  const externalUris = parseArray<ExternalUriLink>(data.externalUris, parseExternalUriLink);
  const mergedFromIds = parseArray<EntityId>(data.mergedFromIds, (item) => {
    const parsed = parseEntityId(item);
    return parsed && parsed !== entityId ? parsed : null;
  });
  const { domains } = data;
  if (!conceptIds || !openLabels || !externalUris || !mergedFromIds) return null;
  if (!Array.isArray(domains) || domains.length === 0 || !domains.every(isOntologyDomain)) {
    return null;
  }
  return { conceptIds, openLabels, externalUris, mergedFromIds, domains };
}

/** Strict runtime parser for stored `OntologyEntity` documents. Returns `null` on invalid data. */
export function toOntologyEntity(id: string, data: unknown): OntologyEntity | null {
  const entityId = parseEntityId(id);
  if (!entityId || !isPlainObject(data)) return null;
  if (!Object.keys(data).every((k) => ENTITY_DOC_KEYS.has(k))) return null;

  const identity = parseEntityIdentityFields(data);
  const collections = parseEntityCollections(entityId, data);
  const embedding = parseEmbedding(data.embedding);
  const salience = parseSalienceState(data.salience);
  const lifecycle = parseEntityLifecycleFields(entityId, data);
  if (!identity || !collections || !isSensitivityTier(data.sensitivity)) return null;
  if (embedding === undefined || !salience || !lifecycle) return null;

  return {
    v: ONTOLOGY_SCHEMA_VERSION,
    id: entityId,
    ...identity,
    ...collections,
    sensitivity: data.sensitivity,
    embedding,
    salience,
    ...lifecycle,
  };
}
