/**
 * Process-shared Vertex explicit context cache registry (`CachedContent` LRU + sliding TTL + prewarm).
 * @module agents/model-provider/explicit-cache-registry
 */
import { billingEnv } from '../../config/gemini-billing-labels.js';
import { createLogger } from '../../utils/safe-logger.js';
import {
  createVertexCacheDefault,
  updateVertexCacheDefault,
  type CreateVertexCacheFn,
  type UpdateVertexCacheFn,
} from './explicit-cache-context.js';
import {
  DEFAULT_MIN_STATIC_CHARS,
  runExplicitCachePrewarm,
  type EnsureWarmInput,
  type ExplicitCacheEntry,
  type PrewarmExplicitCacheInput,
  type PrewarmExplicitCacheResult,
} from './explicit-cache-prewarm.js';

const log = createLogger({ module: 'ExplicitCacheRegistry' });

export { DEFAULT_MIN_STATIC_CHARS };
const DEFAULT_TTL_SECONDS = 2700;
const [MAX_ENTRIES, EXPIRY_SAFETY_MS, REFRESH_MS, COOLDOWN_MS] = [64, 60_000, 300_000, 300_000];
/** Dev and local caches sit idle between sweeps and evals; storage bills every idle hour. */
const DEV_TTL_SECONDS = 600;
/** Shorter than refresh threshold + safety margin would refresh on every use. */
const MIN_TTL_SECONDS = (REFRESH_MS + EXPIRY_SAFETY_MS) / 1000;

/** Prod keeps 45 min; dev and local (billingEnv) 10 min. LLM_CONTEXT_CACHE_TTL_SECONDS overrides. */
export function explicitCacheTtlSeconds(
  env: Record<string, string | undefined> = process.env
): number {
  const override = Number(env.LLM_CONTEXT_CACHE_TTL_SECONDS);
  if (Number.isInteger(override) && override >= MIN_TTL_SECONDS) return override;
  return billingEnv(env) === 'prod' ? DEFAULT_TTL_SECONDS : DEV_TTL_SECONDS;
}

interface ExplicitCacheRegistryOptions {
  maxEntries?: number;
  ttlSeconds?: number;
  expirySafetyMs?: number;
  refreshThresholdMs?: number;
  failureCooldownMs?: number;
  now?: () => number;
  createCache?: CreateVertexCacheFn;
  updateCache?: UpdateVertexCacheFn;
}

interface RefreshOverrides {
  ttlSeconds?: number;
  now?: () => number;
  updateCache?: UpdateVertexCacheFn;
}

function setBoundedMap<V>(map: Map<string, V>, key: string, value: V, limit: number): void {
  map.delete(key);
  map.set(key, value);
  while (map.size > limit) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

/** Bounded LRU registry of Vertex `CachedContent` resources with sliding TTL refresh. */
export class ExplicitContextCacheRegistry {
  private readonly entries = new Map<string, ExplicitCacheEntry>();
  private readonly inFlight = new Map<string, Promise<ExplicitCacheEntry | null>>();
  private readonly refreshInFlight = new Set<string>();
  private readonly failedUntil = new Map<string, number>();
  private readonly cfg: Required<ExplicitCacheRegistryOptions>;

  constructor(options: ExplicitCacheRegistryOptions = {}) {
    this.cfg = {
      maxEntries: Math.max(1, options.maxEntries ?? MAX_ENTRIES),
      ttlSeconds: options.ttlSeconds ?? explicitCacheTtlSeconds(),
      expirySafetyMs: options.expirySafetyMs ?? EXPIRY_SAFETY_MS,
      refreshThresholdMs: options.refreshThresholdMs ?? REFRESH_MS,
      failureCooldownMs: options.failureCooldownMs ?? COOLDOWN_MS,
      now: options.now ?? (() => Date.now()),
      createCache: options.createCache ?? createVertexCacheDefault,
      updateCache: options.updateCache ?? updateVertexCacheDefault,
    };
  }

  static cacheKey(model: string, location: string, prefixSha256: string): string {
    return `${model}:${location}:${prefixSha256}`;
  }

  get size(): number {
    return this.entries.size;
  }

  /** Lookup a live (non-expired) cache entry, promoting it as most-recently-used. */
  get(key: string, nowMs = this.cfg.now()): ExplicitCacheEntry | null {
    const entry = this.entries.get(key);
    if (!entry) return null;
    if (entry.expiresAtMs - this.cfg.expirySafetyMs <= nowMs) {
      this.entries.delete(key);
      return null;
    }
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry;
  }

  /** True when creation for `key` recently failed and is still in circuit cooldown. */
  isInFailureCooldown(key: string, nowMs = this.cfg.now()): boolean {
    const retryAfter = this.failedUntil.get(key);
    if (retryAfter === undefined) return false;
    if (nowMs >= retryAfter) {
      this.failedUntil.delete(key);
      return false;
    }
    return true;
  }

  /** Non-blocking sliding TTL refresh via `caches.update({ name, config: { ttl } })` when < 5 min remains. */
  maybeRefreshTtl(key: string, entry: ExplicitCacheEntry, overrides: RefreshOverrides = {}): void {
    const now = overrides.now ?? this.cfg.now;
    const remainingMs = entry.expiresAtMs - now();
    if (remainingMs >= this.cfg.refreshThresholdMs || this.refreshInFlight.has(key)) return;
    const ttlSeconds = overrides.ttlSeconds ?? this.cfg.ttlSeconds;
    const updateCache = overrides.updateCache ?? this.cfg.updateCache;
    const prefixHashPrefix = entry.prefixSha256.slice(0, 12);
    this.refreshInFlight.add(key);

    void updateCache({ name: entry.resourceName, location: entry.location, ttlSeconds })
      .then((updated) => {
        if (!updated) return;
        const current = this.entries.get(key);
        if (current?.resourceName === entry.resourceName) {
          setBoundedMap(
            this.entries,
            key,
            { ...current, expiresAtMs: updated.expireTimeMs ?? now() + ttlSeconds * 1000 },
            this.cfg.maxEntries
          );
        }
        log.debug(
          {
            model: entry.model,
            location: entry.location,
            prefixHashPrefix,
            remainingMs: Math.max(0, Math.round(remainingMs)),
            ttlSeconds,
          },
          'Refreshed Vertex explicit context cache TTL'
        );
      })
      .catch((err: unknown) => {
        log.warn(
          { model: entry.model, location: entry.location, prefixHashPrefix, error: String(err) },
          'Vertex explicit context cache TTL refresh failed'
        );
      })
      .finally(() => {
        this.refreshInFlight.delete(key);
      });
  }

  /** Ensure a Vertex `CachedContent` exists for `cacheKey` (deduplicated `inFlight` + `failedUntil` cooldown). */
  async ensureWarm(input: EnsureWarmInput): Promise<ExplicitCacheEntry | null> {
    const now = input.now ?? this.cfg.now;
    const existing = this.get(input.cacheKey, now());
    if (existing) return existing;
    const pending = this.inFlight.get(input.cacheKey);
    if (pending) return pending;
    if (this.isInFailureCooldown(input.cacheKey, now())) return null;

    const promise = this.createEntry(
      input,
      input.ttlSeconds ?? this.cfg.ttlSeconds,
      now,
      input.createCache ?? this.cfg.createCache
    );
    this.inFlight.set(input.cacheKey, promise);
    void promise.finally(() => {
      if (this.inFlight.get(input.cacheKey) === promise) this.inFlight.delete(input.cacheKey);
    });
    return promise;
  }

  /** Evict entries whose resourceName matches `errText`, or `fallbackKey` if none matched. */
  evictByErrorText(errText: string, fallbackKey?: string | null): ExplicitCacheEntry[] {
    const evicted: ExplicitCacheEntry[] = [];
    for (const [key, entry] of this.entries.entries()) {
      if (errText.includes(entry.resourceName)) {
        this.entries.delete(key);
        evicted.push(entry);
      }
    }
    if (evicted.length === 0 && fallbackKey !== undefined && fallbackKey !== null) {
      const fallback = this.entries.get(fallbackKey);
      if (fallback) {
        this.entries.delete(fallbackKey);
        evicted.push(fallback);
      }
    }
    return evicted;
  }

  clear(): void {
    this.entries.clear();
    this.inFlight.clear();
    this.refreshInFlight.clear();
    this.failedUntil.clear();
  }

  private async createEntry(
    input: EnsureWarmInput,
    ttlSeconds: number,
    now: () => number,
    createCache: CreateVertexCacheFn
  ): Promise<ExplicitCacheEntry | null> {
    const prefixHashPrefix = input.prefixSha256.slice(0, 12);
    const fail = (): null => {
      setBoundedMap(
        this.failedUntil,
        input.cacheKey,
        now() + this.cfg.failureCooldownMs,
        this.cfg.maxEntries * 2
      );
      return null;
    };
    try {
      const res = await createCache({
        model: input.model,
        location: input.location,
        systemInstruction: input.staticPrefix,
        declarations: input.canonicalTools,
        ttlSeconds,
        displayName: `ferni-${input.prefixSha256.slice(0, 16)}`,
      });
      if (!res?.name) return fail();
      this.failedUntil.delete(input.cacheKey);
      const createdAtMs = now();
      const entry: ExplicitCacheEntry = {
        resourceName: res.name,
        createdAtMs,
        expiresAtMs: res.expireTimeMs ?? createdAtMs + ttlSeconds * 1000,
        prefixSha256: input.prefixSha256,
        model: input.model,
        location: input.location,
      };
      setBoundedMap(this.entries, input.cacheKey, entry, this.cfg.maxEntries);
      log.info(
        {
          model: input.model,
          location: input.location,
          prefixHashPrefix,
          toolCount: input.canonicalTools.length,
          staticChars: input.staticPrefix.length,
        },
        'Vertex explicit context cache created'
      );
      return entry;
    } catch (err: unknown) {
      log.warn(
        { model: input.model, location: input.location, prefixHashPrefix, error: String(err) },
        'Vertex explicit context cache creation failed; continuing with implicit caching'
      );
      return fail();
    }
  }
}

const sharedRegistry = new ExplicitContextCacheRegistry();
export const getSharedExplicitCacheRegistry = (): ExplicitContextCacheRegistry => sharedRegistry;
export const resetExplicitCacheRegistryForTests = (): void => sharedRegistry.clear();
export async function prewarmExplicitContextCache(
  input: PrewarmExplicitCacheInput
): Promise<PrewarmExplicitCacheResult> {
  return runExplicitCachePrewarm(input, input.registry ?? sharedRegistry);
}
