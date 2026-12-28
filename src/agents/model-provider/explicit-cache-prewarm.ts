/**
 * Direct Vertex `CachedContent` prewarm helper for startup/greeting cache warming.
 * @module agents/model-provider/explicit-cache-prewarm
 */
import type { llm } from '@livekit/agents';
import { llmContextCacheEnabled } from '../../config/llm-context-cache-flag.js';
import {
  extractDeclarations,
  extractLeadingSystemText,
  type CreateVertexCacheFn,
  type ExplicitCacheToolDeclaration,
  type UpdateVertexCacheFn,
} from './explicit-cache-context.js';
import {
  canonicalizeDeclarations,
  computePrefixFingerprint,
  splitStablePrefixAndVolatileSuffix,
} from './prefix-cache.js';

export const DEFAULT_MIN_STATIC_CHARS = 4000;

export interface ExplicitCacheEntry {
  readonly resourceName: string;
  readonly createdAtMs: number;
  readonly expiresAtMs: number;
  readonly prefixSha256: string;
  readonly model: string;
  readonly location: string;
}

export interface EnsureWarmInput {
  cacheKey: string;
  model: string;
  location: string;
  prefixSha256: string;
  staticPrefix: string;
  canonicalTools: ExplicitCacheToolDeclaration[];
  ttlSeconds?: number;
  now?: () => number;
  createCache?: CreateVertexCacheFn;
}

export interface PrewarmRegistryLike {
  get: (key: string, nowMs?: number) => ExplicitCacheEntry | null;
  maybeRefreshTtl: (
    key: string,
    entry: ExplicitCacheEntry,
    overrides?: { ttlSeconds?: number; now?: () => number; updateCache?: UpdateVertexCacheFn }
  ) => void;
  ensureWarm: (input: EnsureWarmInput) => Promise<ExplicitCacheEntry | null>;
}

export interface PrewarmExplicitCacheInput {
  model: string;
  location: string;
  chatCtx: llm.ChatContext;
  toolCtx?: llm.ToolContext;
  geminiTools?: unknown;
  env?: Record<string, string | undefined>;
  minStaticChars?: number;
  ttlSeconds?: number;
  registry?: PrewarmRegistryLike;
  createCache?: CreateVertexCacheFn;
  updateCache?: UpdateVertexCacheFn;
  now?: () => number;
}

export interface PrewarmExplicitCacheResult {
  readonly status: 'hit' | 'created' | 'skipped_flag_off' | 'skipped_short_prefix' | 'failed';
  readonly resourceName?: string;
  readonly prefixSha256?: string;
  readonly staticChars?: number;
  readonly toolCount?: number;
}

/** Directly pre-create or reuse a Vertex `CachedContent` resource against `registry`. */
export async function runExplicitCachePrewarm(
  input: PrewarmExplicitCacheInput,
  registry: PrewarmRegistryLike
): Promise<PrewarmExplicitCacheResult> {
  if (!llmContextCacheEnabled(input.env)) return { status: 'skipped_flag_off' };
  const { text: systemText } = extractLeadingSystemText(input.chatCtx);
  const staticPrefix = systemText
    ? splitStablePrefixAndVolatileSuffix(systemText).staticPrefix
    : '';
  if (staticPrefix.length < (input.minStaticChars ?? DEFAULT_MIN_STATIC_CHARS)) {
    return { status: 'skipped_short_prefix', staticChars: staticPrefix.length };
  }
  const canonicalTools = canonicalizeDeclarations(extractDeclarations(input));
  const { prefixSha256 } = computePrefixFingerprint({ staticPrefix, declarations: canonicalTools });
  const cacheKey = `${input.model}:${input.location}:${prefixSha256}`;
  const now = input.now ?? (() => Date.now());
  const base = { prefixSha256, staticChars: staticPrefix.length, toolCount: canonicalTools.length };
  const existing = registry.get(cacheKey, now());
  if (existing) {
    registry.maybeRefreshTtl(cacheKey, existing, {
      ttlSeconds: input.ttlSeconds,
      now,
      updateCache: input.updateCache,
    });
    return { status: 'hit', resourceName: existing.resourceName, ...base };
  }
  const created = await registry.ensureWarm({
    ...input,
    cacheKey,
    prefixSha256,
    staticPrefix,
    canonicalTools,
    now,
  });
  return {
    status: created ? 'created' : 'failed',
    ...(created && { resourceName: created.resourceName }),
    ...base,
  };
}
