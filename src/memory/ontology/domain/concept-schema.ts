/**
 * Core types, constants, and type guards for the Polyhierarchical Concept Lattice.
 *
 * Pure domain module: zero Firestore, vendor SDK, or env-flag imports.
 *
 * @module memory/ontology/domain/concept-schema
 */

import type { CoreEntityType } from './entity-hygiene.js';
import type {
  ConceptId,
  ONTOLOGY_SCHEMA_VERSION,
  OntologyDomain,
  SensitivityTier,
} from './primitives.js';

export const CONCEPT_RELATION_KINDS = [
  'is_a',
  'part_of',
  'analogous_to',
  'opposes',
  'enables',
  'causes',
] as const;
export type ConceptRelationKind = (typeof CONCEPT_RELATION_KINDS)[number];
const RELATION_KIND_SET: ReadonlySet<string> = new Set(CONCEPT_RELATION_KINDS);
export const isConceptRelationKind = (value: unknown): value is ConceptRelationKind =>
  typeof value === 'string' && RELATION_KIND_SET.has(value);

export const HIERARCHICAL_RELATION_KINDS: readonly ConceptRelationKind[] = ['is_a', 'part_of'];

const CONCEPT_SCOPES = ['core_seed', 'global_mkb', 'user_custom'] as const;
export type ConceptScope = (typeof CONCEPT_SCOPES)[number];
const SCOPE_SET: ReadonlySet<string> = new Set(CONCEPT_SCOPES);
export const isConceptScope = (value: unknown): value is ConceptScope =>
  typeof value === 'string' && SCOPE_SET.has(value);

const CONCEPT_LIFECYCLES = [
  'core_seed',
  'candidate',
  'shadow',
  'active',
  'merged',
  'split',
  'deprecated',
] as const;
export type ConceptLifecycle = (typeof CONCEPT_LIFECYCLES)[number];
const LIFECYCLE_SET: ReadonlySet<string> = new Set(CONCEPT_LIFECYCLES);
export const isConceptLifecycle = (value: unknown): value is ConceptLifecycle =>
  typeof value === 'string' && LIFECYCLE_SET.has(value);

type SlotCardinality = 'single' | 'multi';

export const SLOT_VALUE_KINDS = ['string', 'number', 'date', 'boolean', 'entity_ref'] as const;
export type SlotValueKind = (typeof SLOT_VALUE_KINDS)[number];

export type ConceptEntityTarget = CoreEntityType | 'event_frame' | 'predicate';

const SLUG_RE = /^[a-z0-9](?:[a-z0-9_-]{0,78}[a-z0-9])?$/;
export const isValidConceptSlug = (value: unknown): value is string =>
  typeof value === 'string' && SLUG_RE.test(value);

export interface ConceptRelation {
  readonly kind: ConceptRelationKind;
  readonly targetConceptId: ConceptId;
  readonly weight: number;
}

export interface SlotSchema {
  readonly name: string;
  readonly cardinality: SlotCardinality;
  readonly valueKind: SlotValueKind;
  readonly rangeConceptId: ConceptId | null;
  readonly defaultDomain: OntologyDomain;
  readonly replaceable: boolean;
  readonly decayHalfLifeDays: number | null;
}

export interface ConceptStats {
  readonly instanceCount: number;
  readonly distinctCallers: number;
  readonly semanticCoherence: number;
  readonly lastObservedAt: string;
}

export interface OntologyConcept {
  readonly v: typeof ONTOLOGY_SCHEMA_VERSION;
  readonly id: ConceptId;
  readonly scope: ConceptScope;
  /** Non-null member UID iff `scope === 'user_custom'`; always `null` for `core_seed` / `global_mkb`. */
  readonly ownerUserId: string | null;
  readonly schemaEpoch: number;
  readonly slug: string;
  readonly displayName: string;
  readonly description: string;
  readonly coreEntityType: ConceptEntityTarget;
  readonly relations: readonly ConceptRelation[];
  readonly slots: readonly SlotSchema[];
  readonly defaultDomain: OntologyDomain;
  readonly defaultSensitivity: SensitivityTier;
  readonly prototypeEmbedding: readonly number[] | null;
  readonly lifecycle: ConceptLifecycle;
  /** O(1) redirect target when `lifecycle === 'merged'`. */
  readonly mergedIntoConceptId: ConceptId | null;
  /** O(1) redirect targets when a concept has been split into child concepts. */
  readonly splitIntoConceptIds: readonly ConceptId[];
  readonly stats: ConceptStats;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export type ConceptDagValidationResult =
  | { readonly valid: true }
  | {
      readonly valid: false;
      readonly reason: 'cycle' | 'duplicate_id' | 'self_redirect';
      readonly conceptId?: ConceptId;
      readonly cyclePath?: readonly ConceptId[];
    };

export type ConceptRedirectResolution =
  | {
      readonly status: 'active';
      readonly conceptId: ConceptId;
      readonly targetIds: readonly ConceptId[];
      readonly hops: 0;
    }
  | {
      readonly status: 'merged';
      readonly originalConceptId: ConceptId;
      readonly canonicalConceptId: ConceptId;
      readonly targetIds: readonly ConceptId[];
      readonly hops: number;
    }
  | {
      readonly status: 'split';
      readonly originalConceptId: ConceptId;
      readonly splitConceptIds: readonly ConceptId[];
      readonly targetIds: readonly ConceptId[];
      readonly hops: number;
    }
  | { readonly status: 'not_found' | 'cycle_detected' | 'max_hops_exceeded' };
