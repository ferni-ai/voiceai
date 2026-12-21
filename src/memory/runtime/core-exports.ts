/**
 * Core memory store, embedding, vector store, RAG, retrieval, and caching re-exports.
 *
 * @module memory/runtime/core-exports
 */

export { getDefaultStore, InMemoryStore, resetDefaultStore } from '../in-memory-store.js';
export { MemoryStore, type QueryOptions, type SearchResult } from '../store.js';
export { FirestoreStore, getFirestoreStore, resetFirestoreStore } from '../firestore-store.js';
export { getPostgresStore, PostgresStore, resetPostgresStore } from '../postgres-store.js';
export { getRedisCache, RedisCache, resetRedisCache } from '../redis-cache.js';
export { isThirdPartyCallUser } from '../third-party-call.js';

export {
  cosineSimilarity,
  embed,
  embedBatch,
  euclideanDistance,
  findTopK,
  getEmbeddingProvider,
  GoogleEmbeddings,
  LocalEmbeddings,
  OpenAIEmbeddings,
  setEmbeddingProvider,
  VertexAIEmbeddings,
  type EmbeddingConfig,
  type EmbeddingProvider,
  type EmbeddingResult,
} from '../embeddings.js';

export {
  isVectorStore,
  type VectorDocument,
  type VectorFilter,
  type VectorSearchOptions,
  type VectorSearchResult,
  type VectorStoreContract,
  type VectorStoreStats,
} from '../vector-store-interface.js';

export { getVectorStore, resetVectorStore, VectorStore } from '../vector-store.js';
export {
  FirestoreVectorStore,
  getFirestoreVectorStore,
  resetFirestoreVectorStore,
} from '../firestore-vector-store.js';

export {
  formatRAGContext,
  getRAGContext,
  hybridSearch,
  indexAllPersonaContent,
  indexConversationSummary,
  indexPersonaContent,
  ragLookup,
  semanticSearch,
  setActiveVectorStore,
  type RAGContext,
  type RAGResult,
} from '../semantic-rag.js';

export { extractHumanSignals, mergeSignalsIntoMemory } from '../human-signal-extractor.js';
export {
  getSpreadingActivation,
  SpreadingActivationEngine,
  type ActivationResult,
  type SpreadingConfig,
} from '../spreading-activation.js';
export {
  getLearningEngine,
  LearningEngine,
  resetLearningEngine,
  type MemoryReaction,
  type SurfacingEvent,
  type UserLearnings,
} from '../learning-engine.js';
export {
  getProtectionEngine,
  ProtectionEngine,
  resetProtectionEngine,
  type ProtectedMemory,
  type ProtectionLevel,
} from '../protection-engine.js';
export {
  extractFollowUpItems,
  extractOpenQuestions,
  generateRollingSummary,
  summarizeConversation,
  summarizeWithLLM,
  type ConversationTurn,
  type SummarizationOptions,
} from '../summarizer.js';
export {
  clearCurrentSessionMomentsGetter,
  getKeyMomentRetrieval,
  KeyMomentRetrieval,
  setCurrentSessionMomentsGetter,
  type KeyMomentMatch,
} from '../key-moment-retrieval.js';
export {
  buildMemoryIndex,
  clearMemoryIndex,
  computeMemoryEmbeddings,
  getConversationPrimingMemories,
  getIndexStats,
  getPersonRelatedMemories,
  retrieveMemories,
  searchMemoriesByTopic,
  type MemoryItem,
  type RetrievalConfig,
  type RetrievalContext,
  type RetrievedMemory,
} from '../advanced-retrieval.js';
export {
  all,
  allSettled,
  andThen,
  err,
  isErr,
  isOk,
  map,
  mapError,
  memoryError,
  ok,
  retry,
  tryAsync,
  trySync,
  unwrap,
  unwrapOr,
  type MemoryError,
  type MemoryErrorType,
  type Result,
} from '../result.js';
export {
  configureEmbeddingCacheMetrics,
  embedBatchCached,
  embedCached,
  EmbeddingCache,
  getEmbeddingCache,
  resetEmbeddingCache,
  type CachedEmbedding,
  type CacheStats,
  type EmbeddingCacheConfig,
} from '../embedding-cache.js';
export {
  clearAllSemanticCaches,
  clearUserSemanticCache,
  configureSemanticCache,
  findSimilarCached,
  getSemanticCacheStats,
  getUserCacheInfo,
  invalidateSemanticCache,
  resetSemanticCacheStats,
  storeInSemanticCache,
  withSemanticCache,
  type CachedQuery,
  type CacheLookupResult,
  type SemanticCacheConfig,
  type CacheStats as SemanticCacheStats,
} from '../semantic-memory-cache.js';
export {
  configureMemoryRetrieval,
  configurePredictiveWarming,
  detectTimeSignals,
  predictQueries,
  setupMemoryFetcher,
  warmCacheForHandoff,
  warmCacheForSession,
  type DayOfWeek,
  type MemoryRetrievalFn,
  type PredictedQuery,
  type PredictiveCacheConfig,
  type PersonaId as PredictivePersonaId,
  type SessionSignals,
  type TimeOfDay,
  type WarmingResult,
} from '../predictive-cache-warming.js';
