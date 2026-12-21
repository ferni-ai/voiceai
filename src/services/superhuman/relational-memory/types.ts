/**
 * Relational Memory Types: a re-export of the one definition, in
 * services/memory/knowledge-graph/types.ts, through the memory context's
 * index. This used to be a second copy with its own RelationalMemoryToken
 * symbol (#4900).
 *
 * @module @ferni/services/superhuman/relational-memory/types
 */

export type {
  InsideJoke,
  ConversationRitual,
  CommunicationPreference,
  TrustMilestone,
  RelationalMemory,
  RelationshipStats,
  IRelationalMemory,
} from '../../memory/index.js';
export { RelationalMemoryToken } from '../../memory/index.js';
