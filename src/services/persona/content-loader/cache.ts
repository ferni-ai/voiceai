/**
 * LRU-cached loader core and phrase helpers for Persona Content Loader.
 *
 * NOTE: Uses dynamic import of personas/bundles to break the static cycle:
 * personas/bundles -> conversation -> services/persona-content-loader -> personas/bundles
 *
 * @module PersonaContentLoader/Cache
 */

import { createLogger } from '../../../utils/safe-logger.js';
import type { BundleBehaviors } from '../../../personas/bundles/types.js';

const log = createLogger({ module: 'PersonaContentLoader' });

async function loadBundleByIdDynamic(
  personaId: string
): Promise<{ getBehaviors: () => Promise<BundleBehaviors> } | null> {
  const { loadBundleById } = await import('../../../personas/bundles/index.js');
  return loadBundleById(personaId);
}

interface CacheEntry<T> {
  value: T;
  accessedAt: number;
  createdAt: number;
}

interface ContentCacheConfig {
  /** Maximum number of behavior entries (default: 50) */
  maxBehaviorEntries: number;
  /** Maximum number of content entries (default: 500) */
  maxContentEntries: number;
  /** TTL in milliseconds (default: 24 hours) */
  ttlMs: number;
}

const CACHE_CONFIG: ContentCacheConfig = {
  maxBehaviorEntries: 50,
  maxContentEntries: 500,
  ttlMs: 24 * 60 * 60 * 1000, // 24 hours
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

  if (oldest) {
    cache.delete(oldest.key);
  }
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

/** Get cache statistics for monitoring. */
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

/** Prune expired entries from caches. */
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

/** Clear all cached behavior content and reset stats (for testing). */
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

/** Load all behaviors for a persona (cached with LRU eviction). */
export async function loadPersonaBehaviors(personaId: string): Promise<BundleBehaviors | null> {
  const cacheKey = `behaviors:${personaId}`;
  const cached = getFromCache(behaviorCache, cacheKey, 'behavior');
  if (cached) return cached;

  try {
    const bundle = await loadBundleByIdDynamic(personaId);
    if (!bundle) {
      log.warn({ personaId }, 'Persona bundle not found');
      return null;
    }

    const behaviors = await bundle.getBehaviors();
    setInCache(behaviorCache, cacheKey, behaviors, CACHE_CONFIG.maxBehaviorEntries, 'behavior');

    log.debug(
      { personaId, behaviorCount: Object.keys(behaviors).length },
      'Loaded persona behaviors'
    );
    return behaviors;
  } catch (error) {
    log.error({ personaId, error: String(error) }, 'Failed to load persona behaviors');
    return null;
  }
}

/**
 * Load specific behavior content for Ferni (legacy, use loadPersonaContent instead).
 * @deprecated Use loadPersonaContent(personaId, behaviorName) instead
 */
export async function loadFerniContent<T>(behaviorName: keyof BundleBehaviors): Promise<T | null> {
  return loadPersonaContent<T>('ferni', behaviorName);
}

/** Load specific behavior content for ANY persona (cached with LRU eviction). */
export async function loadPersonaContent<T>(
  personaId: string,
  behaviorName: keyof BundleBehaviors
): Promise<T | null> {
  const cacheKey = `${personaId}:${behaviorName}`;
  const cached = getFromCache(contentCache, cacheKey, 'content');
  if (cached !== null) return cached as T;

  const behaviors = await loadPersonaBehaviors(personaId);
  if (!behaviors) return null;

  const content = behaviors[behaviorName] as T | undefined;
  if (content) {
    setInCache(contentCache, cacheKey, content, CACHE_CONFIG.maxContentEntries, 'content');
  }
  return content || null;
}

/** Load persona content with automatic fallback to Ferni when absent. */
export async function loadWithFerniFallback<T>(
  personaId: string,
  behaviorName: keyof BundleBehaviors,
  fallbackMessage?: string
): Promise<T | null> {
  const content = await loadPersonaContent<T>(personaId, behaviorName);
  if (content) return content;

  if (personaId !== 'ferni') {
    if (fallbackMessage) log.debug({ personaId }, fallbackMessage);
    return loadPersonaContent<T>('ferni', behaviorName);
  }
  return null;
}

/** Get a random phrase from an array (with SSML support). */
export function getRandomPhrase(phrases: string[] | undefined): string | null {
  if (!phrases || phrases.length === 0) return null;
  return phrases[Math.floor(Math.random() * phrases.length)];
}

/** Strip SSML tags from a phrase for context injection. */
export function stripSsml(phrase: string): string {
  return phrase
    .replace(/<break[^>]*>/g, ' ')
    .replace(/<\/?[^>]+(>|$)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Get a random phrase, stripped of SSML for LLM context. */
export function getRandomPhraseClean(phrases: string[] | undefined): string | null {
  const phrase = getRandomPhrase(phrases);
  return phrase ? stripSsml(phrase) : null;
}
