/**
 * Vertex AI Explicit Context Caching manager for static persona + core tool prefixes.
 *
 * Uses `@google/genai`'s `client.caches.create()` so calls sharing an immutable
 * system prompt + canonical tool declaration prefix reuse a server-side
 * `cachedContent` handle (75%+ cached input token discount + lower TTFT)
 * instead of relying solely on best-effort implicit prefix caching.
 *
 * Keyed by prefix SHA-256 fingerprint with automatic TTL expiry & graceful fallback.
 *
 * @module agents/model-provider/vertex-explicit-cache
 */

import { getGeminiClient } from '../../config/gemini-config.js';
import { createLogger } from '../../utils/safe-logger.js';
import { errorFields } from '../../utils/error-class.js';
import type { PrefixToolDeclaration } from './prefix-cache.js';

const log = createLogger({ module: 'vertex-explicit-cache' });

const DEFAULT_TTL_SECONDS = 3600;
const REFRESH_BUFFER_MS = 120_000;
const MIN_CACHEABLE_CHARS = 8_000; // ~2,048 tokens minimum for Gemini explicit caching

export interface ExplicitCacheEntry {
  readonly resourceName: string;
  readonly model: string;
  readonly fingerprint: string;
  readonly expiresAtMs: number;
}

export interface ExplicitCacheRequest {
  readonly model: string;
  readonly fingerprint: string;
  readonly systemInstruction: string;
  readonly declarations: readonly PrefixToolDeclaration[];
  readonly ttlSeconds?: number;
}

interface GenAiCachesClient {
  caches?: {
    create(params: {
      model: string;
      config: {
        systemInstruction: string;
        tools?: Array<{ functionDeclarations: readonly PrefixToolDeclaration[] }>;
        ttl: string;
        displayName?: string;
      };
    }): Promise<{ name?: string; expireTime?: string }>;
  };
}

const activeCaches = new Map<string, ExplicitCacheEntry>();
const inflightCreates = new Map<string, Promise<ExplicitCacheEntry | null>>();

function cacheKey(model: string, fingerprint: string): string {
  return `${model}::${fingerprint}`;
}

function getActiveExplicitCache(
  model: string,
  fingerprint: string,
  nowMs = Date.now()
): ExplicitCacheEntry | null {
  const key = cacheKey(model, fingerprint);
  const entry = activeCaches.get(key);
  if (!entry) return null;
  if (entry.expiresAtMs - REFRESH_BUFFER_MS <= nowMs) {
    activeCaches.delete(key);
    return null;
  }
  return entry;
}

/**
 * Ensure a Vertex explicit `cachedContent` handle exists for the static prefix.
 * Coalesces concurrent warmups; returns null (never throws) when unavailable or below token minimum.
 */
export async function ensureVertexExplicitCache(
  req: ExplicitCacheRequest,
  clientOverride?: GenAiCachesClient | null,
  nowMs = Date.now()
): Promise<ExplicitCacheEntry | null> {
  if (req.systemInstruction.length < MIN_CACHEABLE_CHARS) return null;

  const existing = getActiveExplicitCache(req.model, req.fingerprint, nowMs);
  if (existing) return existing;

  const key = cacheKey(req.model, req.fingerprint);
  const inflight = inflightCreates.get(key);
  if (inflight) return inflight;

  const promise = (async (): Promise<ExplicitCacheEntry | null> => {
    try {
      const client = (clientOverride ?? (await getGeminiClient())) as GenAiCachesClient | null;
      if (!client?.caches?.create) return null;

      const ttlSeconds = req.ttlSeconds ?? DEFAULT_TTL_SECONDS;
      const created = await client.caches.create({
        model: req.model,
        config: {
          systemInstruction: req.systemInstruction,
          ...(req.declarations.length > 0 && {
            tools: [{ functionDeclarations: req.declarations }],
          }),
          ttl: `${ttlSeconds}s`,
          displayName: `ferni-${req.fingerprint.slice(0, 12)}`,
        },
      });
      if (!created?.name) return null;

      const parsedExpire = created.expireTime ? Date.parse(created.expireTime) : NaN;
      const expiresAtMs = Number.isFinite(parsedExpire) ? parsedExpire : nowMs + ttlSeconds * 1000;

      const entry: ExplicitCacheEntry = {
        resourceName: created.name,
        model: req.model,
        fingerprint: req.fingerprint,
        expiresAtMs,
      };
      activeCaches.set(key, entry);
      log.info(
        {
          model: req.model,
          prefixKey: req.fingerprint.slice(0, 12),
          ttlSeconds,
          toolCount: req.declarations.length,
        },
        'VERTEX_EXPLICIT_CACHE_CREATED'
      );
      return entry;
    } catch (error) {
      log.warn(
        { model: req.model, prefixKey: req.fingerprint.slice(0, 12), ...errorFields(error) },
        'Vertex explicit context cache creation failed; falling back to implicit caching'
      );
      return null;
    } finally {
      inflightCreates.delete(key);
    }
  })();

  inflightCreates.set(key, promise);
  return promise;
}
