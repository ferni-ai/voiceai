/**
 * Memory system lifecycle: idempotent initialization, conversation history trackers,
 * unified health reporting, and graceful shutdown.
 *
 * @module memory/runtime/memory-lifecycle
 */

import { isDeployedService } from '../../config/environment.js';
import { getLogger } from '../../utils/safe-logger.js';
import { getEmbeddingProvider } from '../embeddings.js';
import type { FirestoreVectorStore } from '../firestore-vector-store.js';
import { indexAllPersonaContent, setActiveVectorStore } from '../semantic-rag.js';
import type { MemoryStore } from '../store.js';
import type { VectorStore } from '../vector-store.js';
import {
  createStore,
  detectStoreType,
  initializeRedisCache,
  isRedisCacheEnabled,
  type StoreType,
} from './store-factory.js';
import {
  closePrimaryStore,
  closeRedisCacheIfEnabled,
  createVectorStore,
  resetVectorStores,
  validateEmbeddingDimensions,
} from './store-internals.js';

export interface MemorySystemConfig {
  store?: MemoryStore;
  storeType?: StoreType;
  enableRedis?: boolean;
  indexPersona?: boolean;
  /** Use persistent Firestore vector store instead of ephemeral in-memory */
  usePersistentVectors?: boolean;
  /** Rehydrate conversation embeddings from Firestore on startup */
  rehydrateConversations?: boolean;
  /** Skip Firestore initialization for lazy loading (connects on first use) */
  skipFirestoreInit?: boolean;
}

export interface MemorySystemResult {
  store: MemoryStore;
  vectorStore: VectorStore | FirestoreVectorStore;
  redisCache: ReturnType<typeof import('../redis-cache.js').getRedisCache> | null;
  storeType: StoreType;
  usePersistentVectors: boolean;
}

export interface MemorySystemHealth {
  overall: 'healthy' | 'degraded' | 'unhealthy';
  initialized: boolean;
  stores: {
    primary: { healthy: boolean; type: StoreType; details?: string };
    vector: { healthy: boolean; usingFallback: boolean; cacheSize: number; details?: string };
    redis: { enabled: boolean; healthy: boolean; details?: string };
  };
  embedding: {
    provider: string;
    dimensions: number;
    dimensionMatch: boolean;
  };
}

/**
 * @deprecated DO NOT USE - FirestoreVectorStore is persistent, no rehydration needed.
 */
export function rehydrateConversationEmbeddings(
  _store: MemoryStore,
  _vectorStore: VectorStore | FirestoreVectorStore
): Promise<number> {
  getLogger().warn(
    '⚠️ rehydrateConversationEmbeddings() is DEPRECATED and does nothing. ' +
      'FirestoreVectorStore is persistent - no rehydration needed. ' +
      'This function will be removed in a future version.'
  );
  return Promise.resolve(0);
}

let cachedMemorySystem: MemorySystemResult | null = null;
let initializingPromise: Promise<MemorySystemResult> | null = null;

async function enableRedisEmbeddingPersistence(
  redisCache: ReturnType<typeof import('../redis-cache.js').getRedisCache> | null
): Promise<void> {
  if (!redisCache || !redisCache.isConnected()) return;
  try {
    const { getEmbeddingCache } = await import('../embedding-cache.js');
    getEmbeddingCache({
      persistentCache: true,
      redisUrl:
        process.env.REDIS_URL ||
        `redis://${process.env.REDIS_HOST || 'localhost'}:${process.env.REDIS_PORT || '6379'}`,
      ttlMs: 24 * 60 * 60 * 1000,
      maxSize: 15000,
    });
    getLogger().info('🚀 Embedding cache persistence enabled via Redis');
  } catch (error) {
    getLogger().debug({ error: String(error) }, 'Embedding cache Redis persistence not available');
  }
}

async function indexPersonaContentSafe(
  vectorStore: VectorStore | FirestoreVectorStore
): Promise<void> {
  try {
    await indexAllPersonaContent(vectorStore as VectorStore);
    getLogger().info('Persona content indexed');
  } catch (error) {
    getLogger().warn(`Failed to index persona content (embeddings may not be available): ${error}`);
  }
}

async function initializeEntityStoreSafe(): Promise<void> {
  try {
    const { initializeEntityStoreIntegration } = await import('../entity-store/integration.js');
    await initializeEntityStoreIntegration();
    getLogger().info('✅ Entity store (Better Than Human memory) initialized');
  } catch (error) {
    getLogger().warn(
      { error: String(error) },
      '⚠️ Entity store initialization failed (legacy memory will be used)'
    );
  }
}

async function doInitializeMemorySystem(config?: MemorySystemConfig): Promise<MemorySystemResult> {
  getLogger().info('Initializing memory system...');

  const storeType = config?.storeType || detectStoreType();
  const usePersistentVectors =
    config?.usePersistentVectors ?? (storeType === 'firestore' || isDeployedService());
  const skipInit = config?.skipFirestoreInit === true;

  const store = config?.store || (await createStore(storeType, skipInit));
  const vectorStore = await createVectorStore(usePersistentVectors, skipInit);

  setActiveVectorStore(vectorStore);
  validateEmbeddingDimensions(usePersistentVectors);

  const redisCache = config?.enableRedis !== false ? await initializeRedisCache() : null;
  await enableRedisEmbeddingPersistence(redisCache);

  if (config?.indexPersona !== false) {
    await indexPersonaContentSafe(vectorStore);
  }

  await initializeEntityStoreSafe();

  getLogger().info(
    `Memory system initialized (store: ${storeType}, vectors: ${usePersistentVectors ? 'persistent' : 'ephemeral'}, redis: ${!!redisCache})`
  );

  return { store, vectorStore, redisCache, storeType, usePersistentVectors };
}

/**
 * Initialize the complete memory system (idempotent; subsequent calls return cached result).
 */
export async function initializeMemorySystem(
  config?: MemorySystemConfig
): Promise<MemorySystemResult> {
  if (cachedMemorySystem) {
    getLogger().debug('Memory system already initialized, returning cached result');
    return cachedMemorySystem;
  }

  if (initializingPromise) {
    return initializingPromise;
  }

  const pending = doInitializeMemorySystem(config);
  initializingPromise = pending;
  try {
    const result = await pending;
    cachedMemorySystem = result;
    return result;
  } finally {
    if (initializingPromise === pending) {
      initializingPromise = null;
    }
  }
}

function readVectorStoreHealth(
  vectorStore: VectorStore | FirestoreVectorStore
): MemorySystemHealth['stores']['vector'] {
  if ('getHealth' in vectorStore && typeof vectorStore.getHealth === 'function') {
    const health = vectorStore.getHealth() as {
      healthy: boolean;
      usingFallback: boolean;
      cacheSize: number;
      fallbackReason?: string;
    };
    return {
      healthy: health.healthy,
      usingFallback: health.usingFallback,
      cacheSize: health.cacheSize,
      details: health.usingFallback ? health.fallbackReason : undefined,
    };
  }
  return { healthy: true, usingFallback: false, cacheSize: 0 };
}

/**
 * Get unified health status of all memory system components.
 */
export function getMemorySystemHealth(): Promise<MemorySystemHealth> {
  const active = cachedMemorySystem;
  if (!active) {
    return Promise.resolve({
      overall: 'unhealthy',
      initialized: false,
      stores: {
        primary: { healthy: false, type: 'memory', details: 'Not initialized' },
        vector: { healthy: false, usingFallback: true, cacheSize: 0, details: 'Not initialized' },
        redis: { enabled: false, healthy: false, details: 'Not initialized' },
      },
      embedding: { provider: 'unknown', dimensions: 0, dimensionMatch: false },
    });
  }

  const vectorHealth = readVectorStoreHealth(active.vectorStore);
  const provider = getEmbeddingProvider();
  const providerDimensions = provider.dimensions;
  const dimensionMatch = providerDimensions === 768;

  let overall: 'healthy' | 'degraded' | 'unhealthy' = 'healthy';
  if (vectorHealth.usingFallback || !dimensionMatch) overall = 'degraded';
  if (!vectorHealth.healthy && !vectorHealth.usingFallback) overall = 'unhealthy';

  const redisEnabled = isRedisCacheEnabled();
  return Promise.resolve({
    overall,
    initialized: true,
    stores: {
      primary: { healthy: true, type: active.storeType },
      vector: vectorHealth,
      redis: { enabled: redisEnabled, healthy: redisEnabled },
    },
    embedding: { provider: provider.model, dimensions: providerDimensions, dimensionMatch },
  });
}

/**
 * Gracefully shut down all memory system components.
 */
export async function shutdownMemorySystem(): Promise<void> {
  getLogger().info('Shutting down memory system...');

  cachedMemorySystem = null;
  initializingPromise = null;

  await closeRedisCacheIfEnabled();
  await closePrimaryStore(detectStoreType());
  await resetVectorStores();

  getLogger().info('Memory system shut down');
}
