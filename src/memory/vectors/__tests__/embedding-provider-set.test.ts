/**
 * setEmbeddingProvider (#4701): a provider set is the one every later get returns, logged once by
 * its model; `null` drops it, and the next get picks one from config and keeps it. Fictional data
 * only.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const logged = vi.hoisted(() => [] as unknown[][]);

vi.mock('../../../utils/safe-logger.js', () => {
  const capture = (...args: unknown[]) => void logged.push(args);
  // Ignore debug chatter from embeddings.ts's top-level Redis circuit-breaker upgrade IIFE.
  const logger = { debug: () => {}, info: capture, warn: capture, error: capture };
  return { createLogger: () => logger, getLogger: () => logger };
});

vi.mock('../../../utils/circuit-breaker.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../utils/circuit-breaker.js')>();
  return {
    ...actual,
    getRedisCircuitBreakerAsync: (name: string) => Promise.resolve(actual.getCircuitBreaker(name)),
  };
});

import { getEmbeddingProvider, LocalEmbeddings, setEmbeddingProvider } from '../embeddings.js';

/** No embedding service configured: a pick from config lands on the local provider. */
const noServices = () => {
  vi.stubEnv('USE_VERTEX_AI', 'false');
  vi.stubEnv('GOOGLE_CLOUD_PROJECT', '');
  vi.stubEnv('OPENAI_API_KEY', '');
  vi.stubEnv('GOOGLE_API_KEY', '');
};

describe('setEmbeddingProvider', () => {
  beforeEach(() => {
    logged.length = 0;
  });

  afterEach(() => {
    setEmbeddingProvider(null);
    vi.unstubAllEnvs();
    logged.length = 0;
  });

  it('a provider set is returned by every get, and logged once by its model', () => {
    noServices();
    const provider = new LocalEmbeddings(8);
    setEmbeddingProvider(provider);
    expect(getEmbeddingProvider()).toBe(provider);
    expect(getEmbeddingProvider()).toBe(provider);
    expect(logged).toEqual([[`Set embedding provider: ${provider.model}`]]);
  });

  it('null drops it: logged as cleared, and the next get picks from config once and keeps it', () => {
    noServices();
    setEmbeddingProvider(new LocalEmbeddings(8));
    logged.length = 0;
    setEmbeddingProvider(null);
    expect(logged).toEqual([['Set embedding provider: none (cleared)']]);
    const picked = getEmbeddingProvider();
    expect(picked).toBeInstanceOf(LocalEmbeddings);
    expect(picked.dimensions).toBe(384); // picked from config, not the one set before
    expect(getEmbeddingProvider()).toBe(picked);
    expect(logged).toHaveLength(2); // the cleared line and one pick
  });
});
