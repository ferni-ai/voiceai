/**
 * Pure entity merge, patch, and construction helpers used by ontology entity use cases.
 * Zero I/O, zero Firestore imports, zero logging.
 *
 * @module memory/ontology/use-cases/entity-merge-helpers
 */

import {
  buildEntitySearchTokens,
  normalizeEntityAliases,
  toOntologyEntity,
  type CoreEntityType,
  type OntologyEntity,
} from '../domain/entity.js';
import {
  ONTOLOGY_SCHEMA_VERSION,
  createDefaultSalienceState,
  normalizeOpenLabel,
  parseOpenLabel,
  type ConceptId,
  type EntityId,
  type ExternalUriLink,
  type OntologyDomain,
  type OpenLabel,
  type SalienceState,
  type SensitivityTier,
} from '../domain/primitives.js';

export interface UpsertEntityInput {
  readonly type: CoreEntityType;
  readonly canonicalName: string;
  readonly statedRelation?: string | null;
  readonly aliases?: readonly string[];
  readonly conceptIds?: readonly ConceptId[];
  readonly openLabels?: readonly OpenLabel[];
  readonly domains?: readonly OntologyDomain[];
  readonly sensitivity?: SensitivityTier;
  readonly externalUris?: readonly ExternalUriLink[];
  readonly embedding?: readonly number[] | null;
  readonly salience?: Partial<SalienceState>;
  readonly sourceRefs?: readonly string[];
  readonly at?: Date;
}

export interface UpdateEntityPatch {
  readonly canonicalName?: string;
  readonly statedRelation?: string | null;
  readonly aliases?: readonly string[];
  readonly conceptIds?: readonly ConceptId[];
  readonly openLabels?: readonly OpenLabel[];
  readonly domains?: readonly OntologyDomain[];
  readonly sensitivity?: SensitivityTier;
  readonly externalUris?: readonly ExternalUriLink[];
  readonly embedding?: readonly number[] | null;
  readonly salience?: Partial<SalienceState>;
  readonly sourceRefs?: readonly string[];
  readonly at?: Date;
}

export function storedDoc(entity: OntologyEntity): Omit<OntologyEntity, 'id'> {
  const { id: _id, ...rest } = entity;
  return rest;
}

export function dedupe<T extends string>(items: readonly T[]): T[] {
  return [...new Set(items)];
}

function laterIso(a: string, b: string): string {
  return Date.parse(b) > Date.parse(a) ? b : a;
}

function defaultDomainsFor(type: CoreEntityType): readonly OntologyDomain[] {
  if (type === 'person') return ['people'];
  if (type === 'event') return ['dates'];
  if (type === 'organization') return ['work'];
  if (type === 'value') return ['practice'];
  return ['general'];
}

export function mergeOpenLabels(
  existing: readonly OpenLabel[],
  incoming: readonly OpenLabel[]
): OpenLabel[] | null {
  const byLabel = new Map<string, OpenLabel>(existing.map((l) => [l.label, l]));
  for (const raw of incoming) {
    const normalized = normalizeOpenLabel(raw.label);
    if (!normalized) return null;
    const candidate = parseOpenLabel({ ...raw, label: normalized });
    if (!candidate) return null;
    const prev = byLabel.get(candidate.label);
    byLabel.set(
      candidate.label,
      prev
        ? {
            label: prev.label,
            conceptId: candidate.conceptId ?? prev.conceptId,
            confidence: Math.max(prev.confidence, candidate.confidence),
            evidenceClaimIds: dedupe([...prev.evidenceClaimIds, ...candidate.evidenceClaimIds]),
            addedAt:
              Date.parse(prev.addedAt) <= Date.parse(candidate.addedAt)
                ? prev.addedAt
                : candidate.addedAt,
          }
        : candidate
    );
  }
  return [...byLabel.values()];
}

export function mergeExternalUris(
  existing: readonly ExternalUriLink[],
  incoming: readonly ExternalUriLink[]
): ExternalUriLink[] {
  const byUri = new Map<string, ExternalUriLink>(existing.map((l) => [l.uri, l]));
  for (const link of incoming) {
    const prev = byUri.get(link.uri);
    if (!prev || link.confidence >= prev.confidence) byUri.set(link.uri, link);
  }
  return [...byUri.values()];
}

export function mergeSalience(
  base: SalienceState,
  other: Partial<SalienceState> | undefined,
  nowIso: string,
  addMention: number
): SalienceState {
  return {
    baseImportance: Math.max(base.baseImportance, other?.baseImportance ?? 0),
    emotionalWeight: Math.max(base.emotionalWeight, other?.emotionalWeight ?? 0),
    stabilityDays: Math.max(base.stabilityDays, other?.stabilityDays ?? base.stabilityDays),
    lastActivatedAt: laterIso(base.lastActivatedAt, other?.lastActivatedAt ?? nowIso),
    mentionCount: base.mentionCount + (other?.mentionCount ?? addMention),
    recallCount: base.recallCount + (other?.recallCount ?? 0),
  };
}

export function buildUpdatedFromUpsert(
  target: OntologyEntity,
  input: UpsertEntityInput,
  cleanedName: string,
  redirected: boolean,
  nowIso: string
): OntologyEntity | null {
  const aliases = normalizeEntityAliases(target.canonicalName, [
    ...target.aliases,
    ...(input.aliases ?? []),
    ...(redirected ? [cleanedName] : []),
  ]);
  const openLabels = mergeOpenLabels(target.openLabels, input.openLabels ?? []);
  if (!openLabels) return null;
  const candidate: OntologyEntity = {
    ...target,
    aliases,
    searchTokens: buildEntitySearchTokens(target.canonicalName, aliases),
    conceptIds: dedupe([...target.conceptIds, ...(input.conceptIds ?? [])]),
    openLabels,
    domains: dedupe([...target.domains, ...(input.domains ?? [])]),
    sensitivity: input.sensitivity ?? target.sensitivity,
    externalUris: mergeExternalUris(target.externalUris, input.externalUris ?? []),
    embedding: input.embedding !== undefined ? input.embedding : target.embedding,
    salience: mergeSalience(target.salience, input.salience, nowIso, 1),
    sourceRefs: dedupe([...target.sourceRefs, ...(input.sourceRefs ?? [])]),
    updatedAt: nowIso,
  };
  return toOntologyEntity(candidate.id, storedDoc(candidate));
}

export function buildCreatedEntity(
  ctx: {
    readonly userId: string;
    readonly derivedId: EntityId;
    readonly canonicalKey: string;
    readonly cleanedName: string;
    readonly nowIso: string;
  },
  input: UpsertEntityInput
): OntologyEntity | null {
  const { userId, derivedId, canonicalKey, cleanedName, nowIso } = ctx;
  const aliases = normalizeEntityAliases(cleanedName, input.aliases ?? []);
  const openLabels = mergeOpenLabels([], input.openLabels ?? []);
  if (!openLabels) return null;
  const hasDomains = input.domains !== undefined && input.domains.length > 0;
  const domains = hasDomains ? dedupe(input.domains) : [...defaultDomainsFor(input.type)];
  const candidate: OntologyEntity = {
    v: ONTOLOGY_SCHEMA_VERSION,
    id: derivedId,
    userId,
    type: input.type,
    canonicalKey,
    canonicalName: cleanedName,
    aliases,
    searchTokens: buildEntitySearchTokens(cleanedName, aliases),
    conceptIds: dedupe(input.conceptIds ?? []),
    openLabels,
    domains,
    sensitivity: input.sensitivity ?? 'ordinary',
    externalUris: mergeExternalUris([], input.externalUris ?? []),
    embedding: input.embedding ?? null,
    salience: {
      ...createDefaultSalienceState(nowIso),
      ...input.salience,
      lastActivatedAt: input.salience?.lastActivatedAt ?? nowIso,
    },
    mergedIntoId: null,
    mergedFromIds: [],
    sourceRefs: dedupe(input.sourceRefs ?? []),
    createdAt: nowIso,
    updatedAt: nowIso,
    forgottenAt: null,
  };
  return toOntologyEntity(candidate.id, storedDoc(candidate));
}

export function buildPatchedEntity(
  target: OntologyEntity,
  nextName: string,
  patch: UpdateEntityPatch,
  nowIso: string
): OntologyEntity | null {
  const renamed = nextName !== target.canonicalName;
  const rawAliases =
    patch.aliases ?? (renamed ? [...target.aliases, target.canonicalName] : target.aliases);
  const aliases = normalizeEntityAliases(nextName, rawAliases);
  const openLabels = patch.openLabels
    ? mergeOpenLabels(target.openLabels, patch.openLabels)
    : [...target.openLabels];
  if (!openLabels) return null;
  const hasDomains = patch.domains !== undefined && patch.domains.length > 0;
  const candidate: OntologyEntity = {
    ...target,
    canonicalName: nextName,
    aliases,
    searchTokens: buildEntitySearchTokens(nextName, aliases),
    conceptIds: patch.conceptIds
      ? dedupe([...target.conceptIds, ...patch.conceptIds])
      : target.conceptIds,
    openLabels,
    domains: hasDomains ? dedupe(patch.domains) : target.domains,
    sensitivity: patch.sensitivity ?? target.sensitivity,
    externalUris: patch.externalUris
      ? mergeExternalUris(target.externalUris, patch.externalUris)
      : target.externalUris,
    embedding: patch.embedding !== undefined ? patch.embedding : target.embedding,
    salience: patch.salience ? { ...target.salience, ...patch.salience } : target.salience,
    sourceRefs: patch.sourceRefs
      ? dedupe([...target.sourceRefs, ...patch.sourceRefs])
      : target.sourceRefs,
    updatedAt: nowIso,
  };
  return toOntologyEntity(candidate.id, storedDoc(candidate));
}
