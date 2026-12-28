/**
 * Pure port interfaces for `OntologyConcept` persistence (global MKB registry
 * and user-custom concepts). Zero Firestore, vendor SDK, or env-flag imports.
 *
 * Implemented by `adapters/firestore/concept-store.ts` in production and by
 * in-memory test doubles in unit tests.
 *
 * @module memory/ontology/ports/concept-store
 */

import type { ConceptLifecycle, ConceptScope, OntologyConcept } from '../domain/concept.js';
import type { ConceptId } from '../domain/primitives.js';

export interface ListConceptsOptions {
  readonly scope?: ConceptScope;
  readonly lifecycle?: ConceptLifecycle;
  readonly epoch?: number;
  readonly includeMerged?: boolean;
  readonly limit?: number;
}

export interface OntologyConceptWriteBatch {
  readonly saveGlobal: (concept: OntologyConcept) => void;
  readonly saveUser: (userId: string, concept: OntologyConcept) => void;
}

/** Storage port for global k-anonymous MKB concepts and user-custom concepts. */
export interface OntologyConceptStore {
  readonly getGlobalConcept: (id: ConceptId, epoch?: number) => Promise<OntologyConcept | null>;
  readonly listGlobalConcepts: (opts?: ListConceptsOptions) => Promise<OntologyConcept[]>;
  readonly saveGlobalConcept: (concept: OntologyConcept) => Promise<void>;
  readonly getUserConcept: (userId: string, id: ConceptId) => Promise<OntologyConcept | null>;
  readonly listUserConcepts: (
    userId: string,
    opts?: ListConceptsOptions
  ) => Promise<OntologyConcept[]>;
  readonly saveUserConcept: (userId: string, concept: OntologyConcept) => Promise<void>;
  readonly runBatch: (
    fn: (batch: OntologyConceptWriteBatch) => Promise<void> | void
  ) => Promise<void>;
}
