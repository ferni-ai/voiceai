/**
 * Shared immutable builder helpers for the curated `core_seed` concept lattice.
 *
 * Pure domain module: zero Firestore, vendor SDK, or env-flag imports.
 *
 * @module memory/ontology/domain/core-seed-builder
 */

import type {
  ConceptEntityTarget,
  ConceptRelation,
  ConceptRelationKind,
  OntologyConcept,
  SlotSchema,
} from './concept.js';
import {
  ONTOLOGY_SCHEMA_VERSION,
  asConceptId,
  type ConceptId,
  type OntologyDomain,
  type SensitivityTier,
} from './primitives.js';

const SEED_TS = '2026-12-09T00:00:00.000Z';
const cid = (slug: string): ConceptId => asConceptId(`cnc_core:${slug}`);

export const rel = (kind: ConceptRelationKind, slug: string, weight = 0.85): ConceptRelation => ({
  kind,
  targetConceptId: cid(slug),
  weight,
});

export const slot = (
  name: string,
  cardinality: SlotSchema['cardinality'],
  valueKind: SlotSchema['valueKind'],
  defaultDomain: OntologyDomain,
  replaceable: boolean,
  decayHalfLifeDays: number | null = null,
  rangeSlug: string | null = null
): SlotSchema => ({
  name,
  cardinality,
  valueKind,
  rangeConceptId: rangeSlug ? cid(rangeSlug) : null,
  defaultDomain,
  replaceable,
  decayHalfLifeDays,
});

export interface SeedSpec {
  readonly slug: string;
  readonly displayName: string;
  readonly description: string;
  readonly coreEntityType: ConceptEntityTarget;
  readonly defaultDomain: OntologyDomain;
  readonly defaultSensitivity?: SensitivityTier;
  readonly relations: readonly ConceptRelation[];
  readonly slots: readonly SlotSchema[];
}

export function buildSeed(spec: SeedSpec): OntologyConcept {
  return {
    v: ONTOLOGY_SCHEMA_VERSION,
    id: cid(spec.slug),
    scope: 'core_seed',
    ownerUserId: null,
    schemaEpoch: 1,
    slug: spec.slug,
    displayName: spec.displayName,
    description: spec.description,
    coreEntityType: spec.coreEntityType,
    relations: spec.relations,
    slots: spec.slots,
    defaultDomain: spec.defaultDomain,
    defaultSensitivity: spec.defaultSensitivity ?? 'ordinary',
    prototypeEmbedding: null,
    lifecycle: 'core_seed',
    mergedIntoConceptId: null,
    splitIntoConceptIds: [],
    stats: { instanceCount: 0, distinctCallers: 0, semanticCoherence: 1, lastObservedAt: SEED_TS },
    createdAt: SEED_TS,
    updatedAt: SEED_TS,
  };
}

export const seed = (
  slug: string,
  displayName: string,
  description: string,
  coreEntityType: ConceptEntityTarget,
  defaultDomain: OntologyDomain,
  relations: readonly ConceptRelation[],
  slots: readonly SlotSchema[],
  defaultSensitivity: SensitivityTier = 'ordinary'
): SeedSpec => ({
  slug,
  displayName,
  description,
  coreEntityType,
  defaultDomain,
  defaultSensitivity,
  relations,
  slots,
});
