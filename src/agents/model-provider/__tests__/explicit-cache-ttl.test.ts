/**
 * Explicit context cache lifetime: prod keeps 45 minutes, dev and local get 10,
 * because their caches sit idle between sweeps and Vertex bills storage per hour.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ExplicitContextCacheRegistry,
  explicitCacheTtlSeconds,
} from '../explicit-cache-registry.js';

const PROD = { K_SERVICE: 'agent', NODE_ENV: 'production' };
const DEV = { K_SERVICE: 'agent', NODE_ENV: 'staging' };

describe('explicitCacheTtlSeconds', () => {
  it('keeps 45 minutes in prod and uses 10 on dev and local', () => {
    expect(explicitCacheTtlSeconds(PROD)).toBe(2700);
    expect(explicitCacheTtlSeconds(DEV)).toBe(600);
    expect(explicitCacheTtlSeconds({ ...PROD, FIRESTORE_DATABASE: 'ferni-dev' })).toBe(600);
    expect(explicitCacheTtlSeconds({})).toBe(600);
  });

  it('takes LLM_CONTEXT_CACHE_TTL_SECONDS, but not below the refresh window', () => {
    expect(explicitCacheTtlSeconds({ ...DEV, LLM_CONTEXT_CACHE_TTL_SECONDS: '1800' })).toBe(1800);
    expect(explicitCacheTtlSeconds({ ...PROD, LLM_CONTEXT_CACHE_TTL_SECONDS: '900' })).toBe(900);
    for (const bad of ['300', 'abc', '600.5', ''])
      expect(explicitCacheTtlSeconds({ ...PROD, LLM_CONTEXT_CACHE_TTL_SECONDS: bad })).toBe(2700);
  });
});

describe('registry default lifetime', () => {
  afterEach(() => vi.unstubAllEnvs());

  const createdWith = async (): Promise<number> => {
    const createCache = vi.fn(async () => ({ name: 'res', expireTimeMs: Date.now() + 600_000 }));
    await new ExplicitContextCacheRegistry({ createCache }).ensureWarm({
      cacheKey: 'k',
      model: 'gemini-3.5-flash',
      location: 'global',
      prefixSha256: 'a'.repeat(64),
      staticPrefix: 'a'.repeat(200),
      canonicalTools: [],
    });
    expect(createCache).toHaveBeenCalledTimes(1);
    return (createCache.mock.calls[0] as unknown as [{ ttlSeconds: number }])[0].ttlSeconds;
  };

  it('creates dev caches with the short lifetime and prod caches with the long one', async () => {
    vi.stubEnv('K_SERVICE', 'agent');
    vi.stubEnv('NODE_ENV', 'staging');
    expect(await createdWith()).toBe(600);
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('FIRESTORE_DATABASE', '(default)');
    expect(await createdWith()).toBe(2700);
  });
});
