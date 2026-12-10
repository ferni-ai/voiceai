/**
 * R4 Speculative Interim-Transcript Prefetcher (`+0ms` voice first-token delta).
 *
 * Fires ego-graph retrieval asynchronously on stable interim transcripts, debouncing
 * and deduplicating rapid partials, cancelling superseded in-flight work on divergence,
 * and serving final-turn lookups from an O(1) in-memory cache with zero blocking I/O.
 *
 * Strictly gated by `EGO_GRAPH_RETRIEVAL` (zero reads/writes when off).
 * Pure module: zero Firestore or vendor SDK imports. Zero PII in logs/stats.
 *
 * @module memory/ontology/retrieval/speculative-prefetch
 */

import { flagOn, type Env } from '../../../config/env-flag.js';
import { createLogger } from '../../../utils/safe-logger.js';

const log = createLogger({ module: 'ontology-speculative-prefetch' });

export interface SpeculativePrefetchOptions {
  readonly debounceMs?: number;
  readonly ttlMs?: number;
  readonly maxEntries?: number;
  readonly minQueryChars?: number;
  readonly matchThreshold?: number;
}

export interface SpeculativePrefetchStats {
  readonly scheduled: number;
  readonly executed: number;
  readonly deduped: number;
  readonly cancelled: number;
  readonly hits: number;
  readonly misses: number;
  readonly errors: number;
  readonly cacheSize: number;
}

export type FinalTurnConsumeResult<T> =
  { readonly hit: true; readonly result: T; readonly cacheAgeMs: number } | { readonly hit: false };

export interface SpeculativePrefetcher<T> {
  readonly onInterimTranscript: (
    sessionId: string,
    userId: string,
    interimText: string,
    env?: Env
  ) => void;
  readonly consumeForFinalTurn: (sessionId: string, finalText: string) => FinalTurnConsumeResult<T>;
  readonly clearSession: (sessionId: string) => void;
  readonly getStats: () => SpeculativePrefetchStats;
}

interface CacheEntry<T> {
  readonly sessionId: string;
  readonly key: string;
  readonly tokens: ReadonlySet<string>;
  readonly result: T;
  readonly storedAtMs: number;
}

interface SessionWork {
  generation: number;
  inFlightKey: string | null;
  timer: ReturnType<typeof setTimeout> | null;
  controller: AbortController | null;
}

export function normalizePrefetchQuery(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeKey(key: string): Set<string> {
  return new Set(key.split(' ').filter((tok) => tok.length >= 2));
}

function jaccardSimilarity(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const tok of a) {
    if (b.has(tok)) inter++;
  }
  const union = a.size + b.size - inter;
  return union > 0 ? inter / union : 0;
}

interface MutableStats {
  scheduled: number;
  executed: number;
  deduped: number;
  cancelled: number;
  hits: number;
  misses: number;
  errors: number;
}

const compositeKey = (sessionId: string, key: string): string => `${sessionId}\0${key}`;

function cancelPendingWork(work: SessionWork, stats: MutableStats): void {
  if (work.timer !== null) {
    clearTimeout(work.timer);
    work.timer = null;
    stats.cancelled++;
  }
  if (work.controller !== null) {
    work.controller.abort();
    work.controller = null;
    work.inFlightKey = null;
    stats.cancelled++;
  }
}

function evictExpiredAndOverflow<T>(
  cache: Map<string, CacheEntry<T>>,
  ttlMs: number,
  maxEntries: number
): void {
  const now = Date.now();
  for (const [k, entry] of cache.entries()) {
    if (now - entry.storedAtMs > ttlMs) cache.delete(k);
  }
  while (cache.size > maxEntries) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

function findCachedMatch<T>(
  cache: Map<string, CacheEntry<T>>,
  sessionId: string,
  key: string,
  ttlMs: number,
  matchThreshold: number,
  now: number
): CacheEntry<T> | null {
  const exact = cache.get(compositeKey(sessionId, key));
  if (exact && now - exact.storedAtMs <= ttlMs) return exact;
  const finalTokens = tokenizeKey(key);
  let best: CacheEntry<T> | null = null;
  let bestSim = 0;
  for (const entry of cache.values()) {
    if (entry.sessionId !== sessionId || now - entry.storedAtMs > ttlMs) continue;
    const sim = jaccardSimilarity(finalTokens, entry.tokens);
    if (sim >= matchThreshold && sim > bestSim) {
      bestSim = sim;
      best = entry;
    }
  }
  return best;
}

/**
 * Creates a session-scoped R4 speculative interim-transcript prefetcher.
 * `executeFn` runs asynchronously on debounced interim transcripts and receives an
 * `AbortSignal` cancelled whenever a newer interim or divergent final turn arrives.
 */
export function createSpeculativePrefetcher<T>(
  executeFn: (userId: string, query: string, signal: AbortSignal) => Promise<T>,
  opts: SpeculativePrefetchOptions = {}
): SpeculativePrefetcher<T> {
  const debounceMs = Math.max(0, opts.debounceMs ?? 40);
  const ttlMs = Math.max(500, opts.ttlMs ?? 15_000);
  const maxEntries = Math.max(4, opts.maxEntries ?? 64);
  const minQueryChars = Math.max(2, opts.minQueryChars ?? 4);
  const matchThreshold = opts.matchThreshold ?? 0.75;

  const cache = new Map<string, CacheEntry<T>>();
  const sessions = new Map<string, SessionWork>();
  const stats: MutableStats = {
    scheduled: 0,
    executed: 0,
    deduped: 0,
    cancelled: 0,
    hits: 0,
    misses: 0,
    errors: 0,
  };

  const runFetch = (sessionId: string, userId: string, key: string, gen: number): void => {
    const work = sessions.get(sessionId);
    if (!work || work.generation !== gen) return;
    const controller = new AbortController();
    work.controller = controller;
    work.inFlightKey = key;
    stats.executed++;

    Promise.resolve()
      .then(() => executeFn(userId, key, controller.signal))
      .then((result) => {
        if (controller.signal.aborted || work.generation !== gen) return;
        work.controller = null;
        work.inFlightKey = null;
        cache.set(compositeKey(sessionId, key), {
          sessionId,
          key,
          tokens: tokenizeKey(key),
          result,
          storedAtMs: Date.now(),
        });
        evictExpiredAndOverflow(cache, ttlMs, maxEntries);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        work.controller = null;
        work.inFlightKey = null;
        stats.errors++;
        log.warn({ sessionId, reason: 'prefetch_failed' }, 'Speculative ego prefetch failed');
      });
  };

  return {
    onInterimTranscript(sessionId, userId, interimText, env = process.env) {
      if (!flagOn('EGO_GRAPH_RETRIEVAL', env)) return;
      const key = normalizePrefetchQuery(interimText);
      if (key.length < minQueryChars) return;
      const cached = cache.get(compositeKey(sessionId, key));
      if (cached && Date.now() - cached.storedAtMs <= ttlMs) {
        stats.deduped++;
        return;
      }
      let work = sessions.get(sessionId);
      if (!work) {
        work = { generation: 0, inFlightKey: null, timer: null, controller: null };
        sessions.set(sessionId, work);
      }
      if (work.inFlightKey === key) {
        stats.deduped++;
        return;
      }
      cancelPendingWork(work, stats);
      work.generation += 1;
      const gen = work.generation;
      stats.scheduled++;
      if (debounceMs === 0) {
        void Promise.resolve().then(() => runFetch(sessionId, userId, key, gen));
      } else {
        work.timer = setTimeout(() => {
          work.timer = null;
          runFetch(sessionId, userId, key, gen);
        }, debounceMs);
      }
    },

    consumeForFinalTurn(sessionId, finalText) {
      const key = normalizePrefetchQuery(finalText);
      const now = Date.now();
      const work = sessions.get(sessionId);
      if (work) cancelPendingWork(work, stats);
      const match = findCachedMatch(cache, sessionId, key, ttlMs, matchThreshold, now);
      if (match) {
        stats.hits++;
        return { hit: true, result: match.result, cacheAgeMs: now - match.storedAtMs };
      }
      stats.misses++;
      return { hit: false };
    },

    clearSession(sessionId) {
      const work = sessions.get(sessionId);
      if (work) {
        cancelPendingWork(work, stats);
        sessions.delete(sessionId);
      }
      for (const [k, entry] of cache.entries()) {
        if (entry.sessionId === sessionId) cache.delete(k);
      }
    },

    getStats: () => ({ ...stats, cacheSize: cache.size }),
  };
}
