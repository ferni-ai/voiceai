/**
 * Live Vertex explicit context caching wrapper for `@livekit/agents-plugin-google` LLMs.
 *
 * When `LLM_CONTEXT_CACHE=on`, separates leading system prompt text into an immutable
 * static prefix and volatile suffix (`prefix-cache.ts`), fingerprints
 * `(model, location, tools, prefix)`, and uses the process-shared
 * `ExplicitContextCacheRegistry` (`explicit-cache-registry.ts`). Once ready (including
 * Turn 1 via cross-session reuse or `prewarmExplicitContextCache()`), turns attach
 * `extraKwargs.cachedContent`, strip leading `system` messages and tool declarations,
 * preserve mid-call `system` recall/safety notes, refresh TTL when < 5 min remains, and
 * record zero-PII explicit cache telemetry for `TURN_RECEIPT`.
 *
 * @module agents/model-provider/explicit-cache-llm
 */

import { llmContextCacheEnabled } from '../../config/llm-context-cache-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import {
  buildCachedChatContext,
  extractDeclarations,
  extractErrorText,
  extractLeadingSystemText,
  hasErrorListener,
  isCacheNotFoundError,
  type CacheChatOptions,
  type CreateVertexCacheFn,
  type UpdateVertexCacheFn,
} from './explicit-cache-context.js';
import {
  DEFAULT_MIN_STATIC_CHARS,
  explicitCacheTtlSeconds,
  ExplicitContextCacheRegistry,
  getSharedExplicitCacheRegistry,
} from './explicit-cache-registry.js';
import {
  dropHistoryCheckpoints,
  historyCheckpointOn,
  historyCheckpoints,
  type CheckpointBase,
} from './history-checkpoint.js';
import {
  canonicalizeDeclarations,
  computePrefixFingerprint,
  splitStablePrefixAndVolatileSuffix,
} from './prefix-cache.js';

const log = createLogger({ module: 'ExplicitCacheLLM' });

export type ExplicitCacheOutcome = 'hit' | 'miss_creating' | 'bypass' | 'error';

export interface ExplicitCacheOutcomeRecord {
  readonly outcome: ExplicitCacheOutcome;
  /** 12-char SHA-256 hex prefix of canonical static prefix + tools, or null when bypassed before fingerprinting. */
  readonly prefixHashPrefix: string | null;
  /** Milliseconds since the Vertex CachedContent resource was created on a hit; null otherwise. */
  readonly resourceAgeMs: number | null;
}

export interface ExplicitCacheTarget {
  readonly model: string;
  readonly location: string;
  readonly registry: ExplicitContextCacheRegistry;
  readonly minStaticChars: number;
  readonly ttlSeconds: number;
  readonly createCache?: CreateVertexCacheFn;
  readonly updateCache?: UpdateVertexCacheFn;
  readonly now?: () => number;
}

export interface ExplicitCacheAttachOptions {
  model: string;
  location: string;
  env?: Record<string, string | undefined>;
  minStaticChars?: number;
  ttlSeconds?: number;
  now?: () => number;
  registry?: ExplicitContextCacheRegistry;
  createCache?: CreateVertexCacheFn;
  updateCache?: UpdateVertexCacheFn;
  onOutcome?: (record: ExplicitCacheOutcomeRecord) => void;
}

const BYPASS: ExplicitCacheOutcomeRecord = {
  outcome: 'bypass',
  prefixHashPrefix: null,
  resourceAgeMs: null,
};

const explicitCacheTargets = new WeakMap<object, ExplicitCacheTarget>();
const explicitCacheOutcomes = new WeakMap<object, ExplicitCacheOutcomeRecord>();

/** Read the explicit cache target attached to an LLM instance (used by `cache-warm.ts`). */
export function getExplicitCacheTarget(model: object): ExplicitCacheTarget | undefined {
  return explicitCacheTargets.get(model);
}

/** Read the explicit KV cache outcome recorded for a request's `ChatContext` (used by `turn-receipt-llm.ts`). */
export function getExplicitCacheOutcome(request: object): ExplicitCacheOutcomeRecord | null {
  return explicitCacheOutcomes.get(request) ?? null;
}

interface ActiveState {
  lastKey: string | null;
  lastCtx: object | null;
  lastPrefix: string | null;
}

/**
 * Wrap a Vertex `@livekit/agents-plugin-google` LLM so live `chat()` calls use an
 * explicit Vertex `CachedContent` resource from the process-shared registry when
 * `LLM_CONTEXT_CACHE=on`.
 */
// eslint-disable-next-line @typescript-eslint/method-signature-style
export function attachExplicitContextCache<T extends { chat(opts: never): unknown }>(
  llmInstance: T,
  options: ExplicitCacheAttachOptions
): T {
  if (typeof llmInstance.chat !== 'function') return llmInstance;
  const now = options.now ?? (() => Date.now());
  const target: ExplicitCacheTarget = {
    model: options.model,
    location: options.location,
    registry: options.registry ?? getSharedExplicitCacheRegistry(),
    minStaticChars: options.minStaticChars ?? DEFAULT_MIN_STATIC_CHARS,
    ttlSeconds: options.ttlSeconds ?? explicitCacheTtlSeconds(),
    createCache: options.createCache,
    updateCache: options.updateCache,
    now: options.now,
  };
  const originalChat = llmInstance.chat.bind(llmInstance) as (opts: CacheChatOptions) => unknown;
  const state: ActiveState = { lastKey: null, lastCtx: null, lastPrefix: null };

  explicitCacheTargets.set(llmInstance, target);
  attachEvictor(llmInstance, target, state, options.onOutcome);
  llmInstance.chat = ((opts: CacheChatOptions): unknown =>
    originalChat(resolveCachedChatOptions(opts, options, target, now, state))) as T['chat'];
  return llmInstance;
}

function recordOutcome(
  chatCtx: object | undefined,
  record: ExplicitCacheOutcomeRecord,
  onOutcome?: (r: ExplicitCacheOutcomeRecord) => void
): void {
  if (chatCtx !== undefined) explicitCacheOutcomes.set(chatCtx, record);
  onOutcome?.(record);
}

function attachEvictor(
  llmInstance: object,
  target: ExplicitCacheTarget,
  state: ActiveState,
  onOutcome?: (r: ExplicitCacheOutcomeRecord) => void
): void {
  if (!hasErrorListener(llmInstance)) return;
  llmInstance.on('error', (ev: unknown) => {
    if (!isCacheNotFoundError(ev)) return;
    // LLM_HISTORY_CHECKPOINT: a missing checkpoint sends later turns back to the prefix cache.
    if (historyCheckpointOn()) void dropHistoryCheckpoints();
    for (const entry of target.registry.evictByErrorText(extractErrorText(ev), state.lastKey)) {
      log.warn(
        { model: target.model, resourceName: entry.resourceName },
        'Evicted expired/missing Vertex explicit cache after LLM error'
      );
    }
    if (state.lastCtx !== null) {
      recordOutcome(
        state.lastCtx,
        { outcome: 'error', prefixHashPrefix: state.lastPrefix, resourceAgeMs: null },
        onOutcome
      );
    }
  });
}

function resolveCachedChatOptions(
  opts: CacheChatOptions,
  options: ExplicitCacheAttachOptions,
  target: ExplicitCacheTarget,
  now: () => number,
  state: ActiveState
): CacheChatOptions {
  const rawChatCtx = opts.chatCtx as CacheChatOptions['chatCtx'] | undefined;
  const blocked =
    !llmContextCacheEnabled(options.env) ||
    rawChatCtx === undefined ||
    (opts.extraKwargs !== undefined && 'cachedContent' in opts.extraKwargs) ||
    // A forced tool choice is a tool_config, which Vertex refuses beside cachedContent (timer-ask-tool.ts).
    (typeof opts.toolChoice === 'object' && opts.toolChoice !== null);
  if (blocked) {
    recordOutcome(rawChatCtx, BYPASS, options.onOutcome);
    return opts;
  }

  const { text: systemText, leadingCount } = extractLeadingSystemText(rawChatCtx);
  const { staticPrefix, volatileSuffix } = systemText
    ? splitStablePrefixAndVolatileSuffix(systemText)
    : { staticPrefix: '', volatileSuffix: '' };
  if (staticPrefix.length < target.minStaticChars) {
    recordOutcome(rawChatCtx, BYPASS, options.onOutcome);
    return opts;
  }

  const canonicalTools = canonicalizeDeclarations(extractDeclarations(opts));
  const fp = computePrefixFingerprint({ staticPrefix, declarations: canonicalTools });
  const prefixHashPrefix = fp.prefixSha256.slice(0, 12);
  const cacheKey = ExplicitContextCacheRegistry.cacheKey(
    target.model,
    target.location,
    fp.prefixSha256
  );
  const nowMs = now();
  const existing = target.registry.get(cacheKey, nowMs);
  if (!existing) {
    const inCooldown = target.registry.isInFailureCooldown(cacheKey, nowMs);
    if (!inCooldown) {
      void target.registry.ensureWarm({
        cacheKey,
        ...target,
        prefixSha256: fp.prefixSha256,
        staticPrefix,
        canonicalTools,
        now,
      });
    }
    recordOutcome(
      opts.chatCtx,
      { outcome: inCooldown ? 'error' : 'miss_creating', prefixHashPrefix, resourceAgeMs: null },
      options.onOutcome
    );
    return opts;
  }

  state.lastKey = cacheKey;
  state.lastCtx = rawChatCtx;
  state.lastPrefix = prefixHashPrefix;
  const resourceAgeMs = Math.max(0, Math.round(nowMs - existing.createdAtMs));
  target.registry.maybeRefreshTtl(cacheKey, existing, { ...target, now });
  recordOutcome(rawChatCtx, { outcome: 'hit', prefixHashPrefix, resourceAgeMs }, options.onOutcome);
  log.debug(
    {
      model: target.model,
      cacheKeyPrefix: prefixHashPrefix,
      resourceAgeMs,
      toolCount: canonicalTools.length,
    },
    'Vertex explicit context cache hit'
  );
  return cachedRequest(opts, {
    leadingCount,
    volatileSuffix,
    prefixCache: existing.resourceName,
    base: { ...target, staticPrefix, canonicalTools, prefixKey: cacheKey },
    env: options.env,
  });
}

/**
 * A hit's request: the cache attached, the leading system prompt and tools left to it. With
 * LLM_HISTORY_CHECKPOINT on a long call, the call's history checkpoint is attached instead and
 * only the turns after it are sent (history-checkpoint.ts).
 */
function cachedRequest(
  opts: CacheChatOptions,
  hit: {
    leadingCount: number;
    volatileSuffix: string;
    prefixCache: string;
    base: CheckpointBase;
    env: Record<string, string | undefined> | undefined;
  }
): CacheChatOptions {
  const { leadingCount, volatileSuffix } = hit;
  const checkpoint = historyCheckpointOn(hit.env)
    ? historyCheckpoints().pick(opts.chatCtx, leadingCount, hit.base)
    : null;
  return {
    ...opts,
    chatCtx: buildCachedChatContext(
      opts.chatCtx,
      checkpoint?.tailFrom ?? leadingCount,
      volatileSuffix
    ),
    toolCtx: undefined,
    geminiTools: undefined,
    extraKwargs: { ...opts.extraKwargs, cachedContent: checkpoint?.name ?? hit.prefixCache },
  };
}
