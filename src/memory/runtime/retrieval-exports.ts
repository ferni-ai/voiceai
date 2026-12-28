/**
 * Consolidation, decay, priming, deduplication, acceleration, metrics,
 * and unified emotional memory re-exports.
 *
 * @module memory/runtime/retrieval-exports
 */

export {
  getMemoryConsolidator,
  MemoryConsolidator,
  resetMemoryConsolidator,
  type ConsolidatedMemory,
  type ConsolidationConfig,
  type ConsolidationResult,
} from '../memory-consolidator.js';

export {
  getMemoryDecayManager,
  MemoryDecayManager,
  resetMemoryDecayManager,
  type DecayingMemory,
  type DecayResult,
  type MemoryDecayConfig,
  type PruneResult,
} from '../memory-decay.js';

export {
  getRetrievalExplainer,
  resetRetrievalExplainer,
  RetrievalExplainer,
  type ConnectionType,
  type ExplainedMemory,
} from '../retrieval-explanations.js';

export {
  getSessionPrimer,
  resetSessionPrimer,
  SessionPrimer,
  type EmotionalContext,
  type OpenThread,
  type PendingFollowUp,
  type RelationshipContext,
  type SessionPrimingConfig,
  type SessionPrimingResult,
} from '../session-priming.js';

export {
  getMemoryDeduplicator,
  MemoryDeduplicator,
  resetMemoryDeduplicator,
  type DeduplicationConfig,
  type DeduplicationStats,
  type DuplicateCheckResult,
  type MergeResult,
} from '../memory-deduplication.js';

export {
  exactJaccardSimilarity,
  findDuplicatesLSH,
  isNativeLshAvailable,
  LSHIndex,
  type DuplicatePair,
  type LSHConfig,
} from '../lsh-deduplication.js';

export { entityKind, entityName, readEntities } from '../dynamic/entity-docs.js';

export {
  batchCosineSimilarity,
  batchEuclideanDistance,
  batchEuclideanDistanceF32,
  batchNormalizeVectorsF32,
  computeCentroidF32,
  euclideanDistanceF32,
  isRustAvailable,
  normalizeVector,
  normalizeVectorF32,
  vectorNormF32,
} from '../rust-accelerator.js';

export {
  checkMemoryHealthAlerts,
  collectMemoryMetrics,
  getMemoryMetricsCollector,
  MemoryMetricsCollector,
  resetMemoryMetricsCollector,
  type DeduplicationMetrics,
  type EmbeddingMetrics,
  type IndexMetrics,
  type MemoryMetrics,
  type MetricAlert,
  type MetricThresholds,
  type RetrievalMetrics,
  type StorageMetrics,
} from '../memory-metrics.js';

export {
  areEmotionalMemoryEnginesConfigured,
  clearAllUnifiedEmotionalMemories,
  clearUnifiedEmotionalMemory,
  configureEmotionalMemoryEngines,
  getUnifiedEmotionalMemory,
  UnifiedEmotionalMemory,
  type BondingEngine,
  type EmotionalBond,
  type EmotionalCheckIn,
  type EmotionalMemoryConfig,
  type EmotionalMemoryEngineFactories,
  type EmotionalMoment,
  type EmotionalPattern,
  type RelationshipStage,
  type EmotionalContext as UnifiedEmotionalContext,
  type UnifiedEmotionalState,
  type UserEmotionalContext,
  type UserEmotionalMoment,
  type UserEmotionEngine,
} from '../emotional-memory-unified.js';
