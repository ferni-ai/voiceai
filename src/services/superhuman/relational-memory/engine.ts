/**
 * Relational memory engine: a re-export of the one engine (defined in
 * services/memory/knowledge-graph/engine.ts, exported by services/memory). This file used to be a second,
 * byte-identical copy with its own in-memory store and singleton, so writes
 * and reads could land in different maps depending on the import path.
 *
 * @module @ferni/services/superhuman/relational-memory/engine
 */
export {
  RelationalMemoryEngine,
  getRelationalMemory,
  createRelationalMemory,
  resetRelationalMemory,
  clearUserData,
} from '../../memory/index.js';
