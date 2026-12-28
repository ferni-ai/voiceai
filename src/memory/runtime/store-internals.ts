/**
 * Internal store initialization, dimension validation, and shutdown helpers
 * used by memory-lifecycle.ts (not part of the public memory barrel).
 *
 * @module memory/runtime/store-internals
 */

import { getLogger } from '../../utils/safe-logger.js';
import { getEmbeddingProvider } from '../embeddings.js';
import { validateMemoryEmbeddingDimensions } from '../embedding-dimension-guard.js';
import { getFirestoreVectorStore, type FirestoreVectorStore } from '../firestore-vector-store.js';
import { getVectorStore, type VectorStore } from '../vector-store.js';
import { isRedisCacheEnabled, type StoreType } from './store-factory.js';

/**
 * Create and optionally initialize the active vector store (persistent Firestore or in-memory).
 */
export async function createVectorStore(
  usePersistentVectors: boolean,
  skipInit: boolean
): Promise<VectorStore | FirestoreVectorStore> {
  if (usePersistentVectors) {
    getLogger().info({ lazy: skipInit }, 'Using persistent FirestoreVectorStore');
    const firestoreVectorStore = getFirestoreVectorStore();
    if (!skipInit) {
      await firestoreVectorStore.initialize();
    }
    return firestoreVectorStore;
  }

  getLogger().info('Using ephemeral in-memory VectorStore');
  const memoryVectorStore = getVectorStore();
  if (!skipInit) {
    await memoryVectorStore.initialize();
  }
  return memoryVectorStore;
}

/**
 * Validate that embedding provider dimensions match vector store configuration.
 */
export function validateEmbeddingDimensions(usePersistentVectors: boolean): void {
  validateMemoryEmbeddingDimensions(getEmbeddingProvider(), usePersistentVectors, getLogger());
}

/** Close Redis cache if enabled during shutdown. */
export async function closeRedisCacheIfEnabled(): Promise<void> {
  if (!isRedisCacheEnabled()) return;
  try {
    const { resetRedisCache } = await import('../redis-cache.js');
    await resetRedisCache();
  } catch (error) {
    getLogger().warn(`Error closing Redis: ${error}`);
  }
}

/** Close the primary store for the given store type during shutdown. */
export async function closePrimaryStore(storeType: StoreType): Promise<void> {
  try {
    switch (storeType) {
      case 'firestore': {
        const { resetFirestoreStore } = await import('../firestore-store.js');
        await resetFirestoreStore();
        break;
      }
      case 'postgres': {
        const { resetPostgresStore } = await import('../postgres-store.js');
        resetPostgresStore();
        break;
      }
      case 'memory':
      default: {
        const { resetDefaultStore } = await import('../in-memory-store.js');
        await resetDefaultStore();
        break;
      }
    }
  } catch (error) {
    getLogger().warn(`Error closing store: ${error}`);
  }
}

/** Reset both ephemeral and persistent vector stores during shutdown. */
export async function resetVectorStores(): Promise<void> {
  try {
    const { resetVectorStore } = await import('../vector-store.js');
    resetVectorStore();
  } catch (error) {
    getLogger().warn(`Error closing ephemeral vector store: ${error}`);
  }

  try {
    const { resetFirestoreVectorStore } = await import('../firestore-vector-store.js');
    void resetFirestoreVectorStore();
  } catch (error) {
    getLogger().warn(`Error closing Firestore vector store: ${error}`);
  }
}
