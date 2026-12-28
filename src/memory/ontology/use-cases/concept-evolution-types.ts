/**
 * Shared types and ID helper for offline Concept Lattice evolution use-cases.
 *
 * Pure module: zero Firestore or vendor SDK imports.
 *
 * @module memory/ontology/use-cases/concept-evolution-types
 */

import { createHash } from 'node:crypto';
import { flagOn, type Env } from '../../../config/env-flag.js';
import type {
  ConceptEntityTarget,
  ConceptLifecycle,
  ConceptRelation,
  OntologyConcept,
  SlotSchema,
} from '../domain/concept.js';
import {
  asConceptId,
  type ConceptId,
  type OntologyDomain,
  type SensitivityTier,
} from '../domain/primitives.js';
import type { ConceptObservation } from './concept-clustering.js';

/** True when `ONTOLOGY_CONCEPT_EVOLUTION` is enabled (defaults to off). */
export function ontologyConceptEvolutionEnabled(env: Env = process.env): boolean {
  return flagOn('ONTOLOGY_CONCEPT_EVOLUTION', env);
}

/** Deterministic opaque ConceptId derived from scope and slug. */
export function deriveConceptId(
  scope: 'global_mkb' | 'user_custom',
  slug: string,
  ownerUserId?: string
): ConceptId {
  const seed = scope === 'global_mkb' ? `global:${slug}` : `user:${ownerUserId ?? ''}:${slug}`;
  const hash = createHash('sha256').update(seed).digest('hex').slice(0, 16);
  return asConceptId(scope === 'global_mkb' ? `cnc_mkb_${hash}` : `cnc_usr_${hash}`);
}

type ConceptEvolutionRefusal =
  | 'disabled'
  | 'not_member'
  | 'k_anonymity_not_met'
  | 'coherence_too_low'
  | 'insufficient_support'
  | 'forgotten_collision'
  | 'pii_detected'
  | 'invalid_label'
  | 'dag_cycle'
  | 'redirect_cycle'
  | 'max_hops_exceeded'
  | 'duplicate_concept'
  | 'not_found'
  | 'cannot_merge_core_seed'
  | 'cannot_merge_split'
  | 'same_concept'
  | 'invalid_split';

export interface PromotionOptions {
  readonly at?: Date;
  readonly env?: Env;
  readonly blockedPiiTerms?: readonly string[];
}

export interface GlobalPromotionCandidate {
  readonly label: string;
  readonly displayName?: string;
  readonly description?: string;
  readonly domain: OntologyDomain;
  readonly coreEntityType: ConceptEntityTarget;
  readonly sensitivity?: SensitivityTier;
  readonly relations: readonly ConceptRelation[];
  readonly slots?: readonly SlotSchema[];
  readonly prototypeEmbedding: readonly number[] | null;
  readonly instanceCount: number;
  readonly distinctCallers: number;
  readonly semanticCoherence: number;
  readonly lastObservedAt: string;
  readonly schemaEpoch?: number;
  readonly lifecycle?: Extract<ConceptLifecycle, 'shadow' | 'active'>;
}

export interface UserPromotionCandidate {
  readonly label: string;
  readonly displayName?: string;
  readonly description?: string;
  readonly domain: OntologyDomain;
  readonly coreEntityType: ConceptEntityTarget;
  readonly sensitivity?: SensitivityTier;
  readonly relations: readonly ConceptRelation[];
  readonly slots?: readonly SlotSchema[];
  readonly prototypeEmbedding: readonly number[] | null;
  readonly instanceCount: number;
  readonly distinctSessions: number;
  readonly semanticCoherence: number;
  readonly lastObservedAt: string;
  readonly forgottenTopics?: readonly string[];
}

export type ConceptPromotionResult =
  | { readonly ok: true; readonly concept: OntologyConcept }
  | { readonly ok: false; readonly reason: ConceptEvolutionRefusal };

export type MergeConceptsResult =
  | {
      readonly ok: true;
      readonly winner: OntologyConcept;
      readonly loser: OntologyConcept;
      readonly repointedIds: readonly ConceptId[];
    }
  | { readonly ok: false; readonly reason: ConceptEvolutionRefusal };

export interface SplitChildSpec {
  readonly slug: string;
  readonly displayName: string;
  readonly description: string;
  readonly extraRelations?: readonly ConceptRelation[];
  readonly slots?: readonly SlotSchema[];
  readonly prototypeEmbedding?: readonly number[] | null;
}

export type SplitConceptResult =
  | {
      readonly ok: true;
      readonly parent: OntologyConcept;
      readonly children: readonly OntologyConcept[];
    }
  | { readonly ok: false; readonly reason: ConceptEvolutionRefusal };

export interface WeeklyConceptEvolutionInput {
  readonly observations: readonly ConceptObservation[];
  readonly schemaEpoch?: number;
  readonly blockedPiiTerms?: readonly string[];
  readonly clusterCosineThreshold?: number;
  readonly at?: Date;
}

export type WeeklyConceptEvolutionResult =
  | {
      readonly ok: true;
      readonly clustersEvaluated: number;
      readonly promotedGlobalCount: number;
      readonly mergedCount: number;
      readonly rejectedKAnonymity: number;
      readonly rejectedPii: number;
      readonly rejectedCoherence: number;
      readonly rejectedCycle: number;
      readonly promotedConceptIds: readonly ConceptId[];
    }
  | { readonly ok: false; readonly reason: 'disabled' };
