/**
 * Memory store backend factory: store type auto-detection, primary store creation,
 * and optional Redis cache initialization.
 *
 * @module memory/runtime/store-factory
 */

import { isDeployedService } from '../../config/environment.js';
import { getLogger } from '../../utils/safe-logger.js';
import type { MemoryStore } from '../store.js';

/** Storage backend type. */
export type StoreType = 'memory' | 'firestore' | 'postgres';

let redisCacheEnabled = false;

/**
 * Detect the appropriate store type based on environment.
 */
export function detectStoreType(): StoreType {
  const explicit = process.env.MEMORY_STORE_TYPE as StoreType | undefined;
  if (explicit && ['memory', 'firestore', 'postgres'].includes(explicit)) {
    return explicit;
  }

  if (isDeployedService()) {
    if (process.env.GOOGLE_CLOUD_PROJECT || process.env.GCLOUD_PROJECT) {
      return 'firestore';
    }
    if (process.env.DATABASE_URL) {
      return 'postgres';
    }
  }

  return 'memory';
}

/**
 * Create the appropriate store based on environment.
 * @param type - Store type to create
 * @param skipInit - If true, skip initialization (for lazy loading)
 */
export async function createStore(type?: StoreType, skipInit = false): Promise<MemoryStore> {
  const storeType = type || detectStoreType();

  getLogger().info({ storeType, lazy: skipInit }, `Creating ${storeType} store...`);

  switch (storeType) {
    case 'firestore': {
      const { getFirestoreStore } = await import('../firestore-store.js');
      const store = getFirestoreStore();
      if (!skipInit) {
        await store.initialize();
      }
      return store;
    }

    case 'postgres': {
      const { getPostgresStore } = await import('../postgres-store.js');
      const store = getPostgresStore();
      if (!skipInit) {
        await store.initialize();
      }
      return store;
    }

    case 'memory':
    default: {
      const { getDefaultStore } = await import('../in-memory-store.js');
      const store = getDefaultStore();
      if (!skipInit) {
        await store.initialize();
      }
      return store;
    }
  }
}

/** Check if Redis cache should be enabled. */
export function shouldUseRedis(): boolean {
  return !!(process.env.REDIS_URL || process.env.REDIS_HOST);
}

/** Initialize Redis cache (optional). */
export async function initializeRedisCache(): Promise<ReturnType<
  typeof import('../redis-cache.js').getRedisCache
> | null> {
  if (!shouldUseRedis()) {
    getLogger().info('Redis not configured, skipping cache layer');
    return null;
  }

  try {
    const { getRedisCache } = await import('../redis-cache.js');
    const cache = getRedisCache();
    await cache.initialize();
    redisCacheEnabled = true;
    getLogger().info('Redis cache enabled');
    return cache;
  } catch (error) {
    getLogger().warn(`Failed to initialize Redis cache: ${error}`);
    return null;
  }
}

/** Check if Redis cache is enabled. */
export function isRedisCacheEnabled(): boolean {
  return redisCacheEnabled;
}
