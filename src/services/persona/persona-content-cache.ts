/**
 * LRU content cache for PersonaContentLoader.
 * Extracted from persona-content-loader.ts to separate caching from loader wiring.
 */

import { createLogger } from '../../utils/safe-logger.js';
import type { BundleBehaviors } from '../../personas/bundles/types.js';

const log = createLogger({ module: 'PersonaContentLoader' });

interface CacheEntry<T> {
  value: T;
  accessedAt: number;
  createdAt: number;
}

interface ContentCacheConfig {
  maxBehaviorEntries: number;
  maxContentEntries: number;
  ttlMs: number;
}

const CACHE_CONFIG: ContentCacheConfig = {
  maxBehaviorEntries: 50,
  maxContentEntries: 500,
  ttlMs: 24 * 60 * 60 * 1000,
};

const behaviorCache = new Map<string, CacheEntry<BundleBehaviors>>();
const contentCache = new Map<string, CacheEntry<unknown>>();

const cacheStats = {
  behaviorHits: 0,
  behaviorMisses: 0,
  behaviorEvictions: 0,
  contentHits: 0,
  contentMisses: 0,
  contentEvictions: 0,
};

function isExpired<T>(entry: CacheEntry<T>): boolean {
  return Date.now() - entry.createdAt > CACHE_CONFIG.ttlMs;
}

function evictLRU<T>(cache: Map<string, CacheEntry<T>>): void {
  let oldest: { key: string; accessedAt: number } | null = null;
  for (const [key, entry] of cache.entries()) {
    if (!oldest || entry.accessedAt < oldest.accessedAt) {
      oldest = { key, accessedAt: entry.accessedAt };
    }
  }
  if (oldest) cache.delete(oldest.key);
}

export function getCachedBehaviors(key: string): BundleBehaviors | null {
  return getFromCache(behaviorCache, key, 'behavior');
}

export function setCachedBehaviors(key: string, value: BundleBehaviors): void {
  setInCache(behaviorCache, key, value, CACHE_CONFIG.maxBehaviorEntries, 'behavior');
}

export function getCachedContent<T>(key: string): T | null {
  return getFromCache(contentCache, key, 'content') as T | null;
}

export function setCachedContent<T>(key: string, value: T): void {
  setInCache(contentCache, key, value, CACHE_CONFIG.maxContentEntries, 'content');
}

function getFromCache<T>(
  cache: Map<string, CacheEntry<T>>,
  key: string,
  statsKey: 'behavior' | 'content'
): T | null {
  const entry = cache.get(key);
  if (!entry) {
    if (statsKey === 'behavior') cacheStats.behaviorMisses++;
    else cacheStats.contentMisses++;
    return null;
  }
  if (isExpired(entry)) {
    cache.delete(key);
    if (statsKey === 'behavior') cacheStats.behaviorMisses++;
    else cacheStats.contentMisses++;
    return null;
  }
  entry.accessedAt = Date.now();
  if (statsKey === 'behavior') cacheStats.behaviorHits++;
  else cacheStats.contentHits++;
  return entry.value;
}

function setInCache<T>(
  cache: Map<string, CacheEntry<T>>,
  key: string,
  value: T,
  maxSize: number,
  statsKey: 'behavior' | 'content'
): void {
  if (cache.size >= maxSize) {
    evictLRU(cache);
    if (statsKey === 'behavior') cacheStats.behaviorEvictions++;
    else cacheStats.contentEvictions++;
  }
  const now = Date.now();
  cache.set(key, { value, accessedAt: now, createdAt: now });
}

export function getContentCacheStats(): {
  behaviors: { size: number; hits: number; misses: number; evictions: number; hitRate: number };
  content: { size: number; hits: number; misses: number; evictions: number; hitRate: number };
} {
  const behaviorTotal = cacheStats.behaviorHits + cacheStats.behaviorMisses;
  const contentTotal = cacheStats.contentHits + cacheStats.contentMisses;
  return {
    behaviors: {
      size: behaviorCache.size,
      hits: cacheStats.behaviorHits,
      misses: cacheStats.behaviorMisses,
      evictions: cacheStats.behaviorEvictions,
      hitRate: behaviorTotal > 0 ? cacheStats.behaviorHits / behaviorTotal : 0,
    },
    content: {
      size: contentCache.size,
      hits: cacheStats.contentHits,
      misses: cacheStats.contentMisses,
      evictions: cacheStats.contentEvictions,
      hitRate: contentTotal > 0 ? cacheStats.contentHits / contentTotal : 0,
    },
  };
}

export function pruneExpiredContent(): { behaviors: number; content: number } {
  let behaviorsPruned = 0;
  let contentPruned = 0;
  for (const [key, entry] of behaviorCache.entries()) {
    if (isExpired(entry)) {
      behaviorCache.delete(key);
      behaviorsPruned++;
    }
  }
  for (const [key, entry] of contentCache.entries()) {
    if (isExpired(entry)) {
      contentCache.delete(key);
      contentPruned++;
    }
  }
  if (behaviorsPruned > 0 || contentPruned > 0) {
    log.info({ behaviorsPruned, contentPruned }, 'Pruned expired content cache entries');
  }
  return { behaviors: behaviorsPruned, content: contentPruned };
}

export function clearContentCache(): void {
  behaviorCache.clear();
  contentCache.clear();
  cacheStats.behaviorHits = 0;
  cacheStats.behaviorMisses = 0;
  cacheStats.behaviorEvictions = 0;
  cacheStats.contentHits = 0;
  cacheStats.contentMisses = 0;
  cacheStats.contentEvictions = 0;
}
