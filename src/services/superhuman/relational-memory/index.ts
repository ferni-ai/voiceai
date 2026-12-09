/**
 * Relational Memory Module
 *
 * The one relational memory: turn-handler.ts, the superhuman intelligence context
 * and the DI container import ./engine.js. This index used to re-export a second
 * copy in services/memory/knowledge-graph/ (its own engine state and its own
 * RelationalMemoryToken), so its tests checked a copy production never ran. That
 * copy is gone (#4900).
 *
 * @module @ferni/services/superhuman/relational-memory
 */

// Types
export type {
  InsideJoke,
  ConversationRitual,
  CommunicationPreference,
  TrustMilestone,
  RelationalMemory,
  RelationshipStats,
  IRelationalMemory,
} from './types.js';

export { RelationalMemoryToken } from './types.js';

// Engine
export {
  RelationalMemoryEngine,
  getRelationalMemory,
  createRelationalMemory,
  resetRelationalMemory,
  clearUserData,
} from './engine.js';
