/**
 * Meaningful Silence Content Cache & Recency Tracking
 *
 * Caches dynamically loaded persona silence bundles and tracks recently used
 * phrases per session to prevent repetition.
 *
 * @module personas/meaningful-silence/cache
 */

import {
  loadSilenceResponses,
  type SilenceResponses,
} from '../../services/persona-content-loader.js';
import { getLogger } from '../../utils/safe-logger.js';
import { getCanonicalPersonaId } from '../voice-registry.js';

const log = getLogger();

const silenceContentCache = new Map<string, SilenceResponses | null>();
const recentlyUsedPhrases = new Map<string, Set<string>>();
const MAX_RECENT_PHRASES = 10;

/** Track phrase usage for recency */
export function trackPhraseUsage(sessionId: string, phrase: string): void {
  if (!sessionId) return;
  if (!recentlyUsedPhrases.has(sessionId)) {
    recentlyUsedPhrases.set(sessionId, new Set());
  }
  const used = recentlyUsedPhrases.get(sessionId)!;
  used.add(phrase);
  if (used.size > MAX_RECENT_PHRASES) {
    const arr = Array.from(used);
    arr.shift();
    recentlyUsedPhrases.set(sessionId, new Set(arr));
  }
}

/** Check if phrase was recently used */
export function wasRecentlyUsed(sessionId: string, phrase: string): boolean {
  if (!sessionId) return false;
  return recentlyUsedPhrases.get(sessionId)?.has(phrase) ?? false;
}

/** Load silence responses for a persona with caching. */
export async function getSilenceContent(personaId: string): Promise<SilenceResponses | null> {
  const canonicalId = getCanonicalPersonaId(personaId);

  if (silenceContentCache.has(canonicalId)) {
    return silenceContentCache.get(canonicalId) || null;
  }

  try {
    const content = await loadSilenceResponses(canonicalId);
    silenceContentCache.set(canonicalId, content);
    if (content) {
      log.debug({ personaId: canonicalId }, 'Loaded dynamic silence content');
    }
    return content;
  } catch (error) {
    log.warn({ error: String(error), personaId: canonicalId }, 'Failed to load silence content');
    silenceContentCache.set(canonicalId, null);
    return null;
  }
}

/** Pick a random item from a non-empty array. */
export function randomFrom<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

export const silenceCacheOps = {
  getSilenceContent,
  clearSilenceRecency(sessionId: string): void {
    recentlyUsedPhrases.delete(sessionId);
  },
  async preloadSilenceContent(personaId: string): Promise<void> {
    await getSilenceContent(personaId);
  },
  clearSilenceContentCache(): void {
    silenceContentCache.clear();
  },
};
