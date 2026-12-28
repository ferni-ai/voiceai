/**
 * Shared L2 kernel contracts for data-layer store types, entity taxonomy, and indexing policies.
 *
 * Lives in L2 (`src/types/`) so L3 domain services and memory persistence policies do not
 * depend on L1 `src/services/data-layer/types.ts`.
 *
 * @module types/data-layer-kernel
 */

import type { CoreEntityType } from './data-layer-core-entities.js';
import type { ExtendedEntityType } from './data-layer-extended-entities.js';

// ============================================================================
// STORE TYPES
// ============================================================================

export type StoreType =
  // Original stores
  | 'productivity'
  | 'financial'
  | 'life-data'
  // New semantic stores
  | 'trust'
  | 'superhuman'
  | 'superhuman-intelligence'
  | 'calendar'
  | 'contacts'
  | 'coaching'
  | 'scheduling'
  | 'conversation'
  | 'memory'
  | 'health'
  | 'media'
  | 'career'
  | 'emotional'
  | 'wisdom'
  | 'session-context'
  | 'life-stage'
  | 'outreach'
  | 'tool_output';

export type ChangeType = 'create' | 'update' | 'delete';

// ============================================================================
// ENTITY TYPES (98 Total)
// ============================================================================

export type EntityType = CoreEntityType | ExtendedEntityType;

// ============================================================================
// INDEXING POLICY
// ============================================================================

export type IndexingPriority = 'always' | 'active_only' | 'important_only' | 'never';

/**
 * Policy for what to index per entity type
 */
export interface EntityIndexingPolicy {
  entityType: EntityType;
  priority: IndexingPriority;
  /** Only index if these conditions are met */
  conditions?: {
    /** Only index active items */
    activeOnly?: boolean;
    /** Only index high/urgent priority */
    importantOnly?: boolean;
    /** Maximum items to index per user */
    maxPerUser?: number;
    /** Minimum value to index (e.g., budget > $100) */
    minValue?: number;
  };
  /** Fields to include in the indexed content */
  contentFields: string[];
  /** TTL in days (0 = no expiry) */
  ttlDays: number;
}

/**
 * Full indexing policy configuration
 */
export interface IndexingPolicy {
  entities: EntityIndexingPolicy[];
  /** Global max documents per user */
  maxDocsPerUser: number;
  /** Debounce time for batching changes */
  debounceMs: number;
}
