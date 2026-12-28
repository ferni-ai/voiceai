/**
 * Pure port interfaces for OntologyEntity persistence and transactional merge/redirect.
 * Zero Firestore, vendor SDK, or infrastructure imports (memory-purity invariant).
 *
 * Implemented by `adapters/firestore/entity-store.ts` in production and by in-memory
 * test doubles in unit tests.
 *
 * @module memory/ontology/ports/ontology-store
 */

import type { CoreEntityType, OntologyEntity } from '../domain/entity.js';
import type { EntityId } from '../domain/primitives.js';

export interface ListEntitiesOptions {
  readonly type?: CoreEntityType;
  readonly includeMerged?: boolean;
  readonly includeForgotten?: boolean;
  readonly limit?: number;
}

/**
 * Read-before-write transactional handle for atomic entity upserts, updates,
 * and non-destructive merge-with-redirect operations.
 */
export interface OntologyEntityTransaction {
  /** True when the user's account record is absent or marked erasing. */
  readonly isAccountErased: (userId: string) => Promise<boolean>;
  readonly getById: (userId: string, id: EntityId) => Promise<OntologyEntity | null>;
  readonly getByCanonicalKey: (
    userId: string,
    canonicalKey: string
  ) => Promise<OntologyEntity | null>;
  /** Lists entities whose `mergedIntoId` currently points to `targetId` (for path compression). */
  readonly listMergedInto: (userId: string, targetId: EntityId) => Promise<OntologyEntity[]>;
  /** Buffers an entity write for atomic commit when the transaction finishes. */
  readonly save: (userId: string, entity: OntologyEntity) => void;
}

/** Storage port for canonical `OntologyEntity` records. */
export interface OntologyEntityStore {
  readonly getById: (userId: string, id: EntityId) => Promise<OntologyEntity | null>;
  readonly getByCanonicalKey: (
    userId: string,
    canonicalKey: string
  ) => Promise<OntologyEntity | null>;
  readonly listByUser: (userId: string, opts?: ListEntitiesOptions) => Promise<OntologyEntity[]>;
  readonly runTransaction: <T>(fn: (tx: OntologyEntityTransaction) => Promise<T>) => Promise<T>;
}
