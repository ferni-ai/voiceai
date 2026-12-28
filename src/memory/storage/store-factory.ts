/**
 * Store Factory - Provides the appropriate store based on environment
 *
 * This factory abstracts away the store selection logic so services
 * can simply call `getStore()` without knowing about the underlying implementation.
 */

import { getLogger } from '../../utils/safe-logger.js';
import type { MemoryStore } from './store.js';
import { getDefaultStore } from './in-memory-store.js';

const logger = getLogger().child({ module: 'StoreFactory' });

let storeInstance: MemoryStore | null = null;
// FIX: Cache initialization promise to prevent race conditions
let initializationPromise: Promise<MemoryStore> | null = null;

/**
 * Get the active memory store
 *
 * Selection priority:
 * 1. Firestore (in production or on Cloud Run, with GOOGLE_CLOUD_PROJECT or K_SERVICE)
 * 2. Postgres (if DATABASE_URL is set)
 * 3. In-memory (fallback for development)
 */
export async function getStore(): Promise<MemoryStore> {
  // Return existing instance if already initialized
  if (storeInstance) {
    return storeInstance;
  }

  // Return cached promise if initialization is in progress
  if (initializationPromise) {
    return initializationPromise;
  }

  // Start initialization and cache the promise
  initializationPromise = initializeStore();

  try {
    const store = await initializationPromise;
    return store;
  } finally {
    // Clear the promise cache after completion
    initializationPromise = null;
  }
}

async function initializeStore(): Promise<MemoryStore> {
  // A Cloud Run service is deployed even when it isn't production: the dev UI host runs with
  // NODE_ENV=staging and FIRESTORE_DATABASE=ferni-dev, and kept profiles in memory without this
  // (lost on restart, so the account read as erased to the consent store).
  const isDeployed = process.env.NODE_ENV === 'production' || Boolean(process.env.K_SERVICE);
  // Cloud Run sets K_SERVICE; the UI service has no GOOGLE_CLOUD_PROJECT, so without this it
  // served profiles from memory (logged "Using in-memory store") and never reached Firestore.
  const hasGCP = Boolean(process.env.GOOGLE_CLOUD_PROJECT || process.env.K_SERVICE);
  const hasPostgres = Boolean(process.env.DATABASE_URL);

  try {
    if (isDeployed && hasGCP) {
      const { getFirestoreStore } = await import('./firestore-store.js');
      storeInstance = getFirestoreStore();
      logger.info('Using Firestore store');
    } else if (hasPostgres) {
      const { getPostgresStore } = await import('./postgres-store.js');
      storeInstance = getPostgresStore();
      logger.info('Using Postgres store');
    } else {
      storeInstance = getDefaultStore();
      logger.info('Using in-memory store');
    }
  } catch (error) {
    logger.warn(
      { error: String(error) },
      'Failed to initialize preferred store, falling back to in-memory'
    );
    storeInstance = getDefaultStore();
  }

  return storeInstance;
}

/**
 * Get store synchronously (returns null if not yet initialized)
 */
export function getStoreSync(): MemoryStore | null {
  return storeInstance;
}

/**
 * Reset the store instance (useful for testing)
 */
export function resetStore(): void {
  storeInstance = null;
  initializationPromise = null;
}

/**
 * Initialize store with a specific instance (useful for DI)
 */
export function setStore(store: MemoryStore): void {
  storeInstance = store;
}

export default {
  getStore,
  getStoreSync,
  resetStore,
  setStore,
};
