/**
 * Live Vertex explicit context caching wrapper for `@livekit/agents-plugin-google` LLMs.
 *
 * When `LLM_CONTEXT_CACHE=on`, separates leading system prompt text into an immutable
 * static prefix and volatile suffix (`prefix-cache.ts`), fingerprints
 * `(model, location, tools, prefix)`, and creates a Vertex `CachedContent` resource
 * asynchronously in the background. Once ready, subsequent turns attach
 * `extraKwargs.cachedContent`, strip only leading `system` messages and tool
 * declarations, preserve any mid-call `system` recall/safety messages in-place, and
 * relocate any volatile suffix into a leading `user` context message. If `llmInstance`
 * emits an `llm_error` with 404/NOT_FOUND, the entry is evicted so the next turn falls
 * back seamlessly to implicit caching.
 *
 * @module agents/model-provider/explicit-cache-llm
 */

import { getGeminiClient } from '../../config/gemini-config.js';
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
  type ExplicitCacheToolDeclaration,
} from './explicit-cache-context.js';
import {
  canonicalizeDeclarations,
  computePrefixFingerprint,
  splitStablePrefixAndVolatileSuffix,
} from './prefix-cache.js';

const log = createLogger({ module: 'ExplicitCacheLLM' });

const DEFAULT_MIN_STATIC_CHARS = 4000;
const DEFAULT_TTL_SECONDS = 2700; // 45 minutes
const EXPIRY_SAFETY_MS = 60_000;
const FAILURE_COOLDOWN_MS = 5 * 60_000;
const MAX_CACHE_ENTRIES = 32;

interface CacheEntry {
  resourceName: string;
  expiresAtMs: number;
}

interface VertexCacheCreator {
  caches?: {
    create?: (req: {
      model: string;
      config: {
        systemInstruction: string;
        tools?: Array<{ functionDeclarations: ExplicitCacheToolDeclaration[] }>;
        ttl: string;
        displayName: string;
      };
    }) => Promise<{ name?: string; expireTime?: string }>;
  };
}

export interface ExplicitCacheAttachOptions {
  model: string;
  location: string;
  env?: Record<string, string | undefined>;
  minStaticChars?: number;
  ttlSeconds?: number;
  now?: () => number;
  createCache?: (input: {
    model: string;
    location: string;
    systemInstruction: string;
    declarations: ExplicitCacheToolDeclaration[];
    ttlSeconds: number;
    displayName: string;
  }) => Promise<{ name: string; expireTimeMs?: number } | null>;
}

async function createVertexCacheDefault(input: {
  model: string;
  location: string;
  systemInstruction: string;
  declarations: ExplicitCacheToolDeclaration[];
  ttlSeconds: number;
  displayName: string;
}): Promise<{ name: string; expireTimeMs?: number } | null> {
  const client = (await getGeminiClient(input.location)) as VertexCacheCreator | null;
  if (!client?.caches?.create) return null;
  const created = await client.caches.create({
    model: input.model,
    config: {
      systemInstruction: input.systemInstruction,
      ...(input.declarations.length > 0 && {
        tools: [{ functionDeclarations: input.declarations }],
      }),
      ttl: `${input.ttlSeconds}s`,
      displayName: input.displayName,
    },
  });
  if (!created?.name) return null;
  const parsedExpiry = created.expireTime ? Date.parse(created.expireTime) : Number.NaN;
  return {
    name: created.name,
    expireTimeMs: Number.isFinite(parsedExpiry) ? parsedExpiry : undefined,
  };
}

function setBoundedEntry(map: Map<string, CacheEntry>, key: string, entry: CacheEntry): void {
  if (map.has(key)) map.delete(key);
  map.set(key, entry);
  if (map.size > MAX_CACHE_ENTRIES) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
}

/**
 * Wrap a Vertex `@livekit/agents-plugin-google` LLM so live `chat()` calls use an
 * explicit Vertex `CachedContent` resource when `LLM_CONTEXT_CACHE=on`.
 */
// eslint-disable-next-line @typescript-eslint/method-signature-style
export function attachExplicitContextCache<T extends { chat(opts: never): unknown }>(
  llmInstance: T,
  options: ExplicitCacheAttachOptions
): T {
  if (typeof llmInstance.chat !== 'function') return llmInstance;

  const entries = new Map<string, CacheEntry>();
  const inFlight = new Map<string, Promise<void>>();
  const failedUntil = new Map<string, number>();
  let lastUsedCacheKey: string | null = null;
  const minStaticChars = options.minStaticChars ?? DEFAULT_MIN_STATIC_CHARS;
  const ttlSeconds = options.ttlSeconds ?? DEFAULT_TTL_SECONDS;
  const now = options.now ?? (() => Date.now());
  const createCache = options.createCache ?? createVertexCacheDefault;
  const originalChat = llmInstance.chat.bind(llmInstance) as (opts: CacheChatOptions) => unknown;

  // `@livekit/agents` emits `{ type: 'llm_error', error }` on the LLM EventEmitter
  // (not on LLMStream). Attach once to evict expired/deleted Vertex cache entries.
  if (hasErrorListener(llmInstance)) {
    llmInstance.on('error', (ev: unknown) => {
      if (!isCacheNotFoundError(ev)) return;
      const errText = extractErrorText(ev);
      let evicted = false;
      for (const [key, entry] of entries.entries()) {
        if (errText.includes(entry.resourceName)) {
          entries.delete(key);
          evicted = true;
          log.warn(
            { model: options.model, resourceName: entry.resourceName },
            'Evicted expired/missing Vertex explicit cache after LLM error'
          );
        }
      }
      if (!evicted && lastUsedCacheKey && entries.has(lastUsedCacheKey)) {
        const entry = entries.get(lastUsedCacheKey);
        entries.delete(lastUsedCacheKey);
        log.warn(
          { model: options.model, resourceName: entry?.resourceName },
          'Evicted active Vertex explicit cache after LLM error'
        );
      }
    });
  }

  const scheduleWarm = (
    cacheKey: string,
    staticPrefix: string,
    canonicalTools: ExplicitCacheToolDeclaration[]
  ): void => {
    if (inFlight.has(cacheKey)) return;
    const retryAfter = failedUntil.get(cacheKey);
    if (retryAfter !== undefined && now() < retryAfter) return;
    const displayName = `ferni-${cacheKey.slice(-16)}`;
    const promise = (async () => {
      try {
        const res = await createCache({
          model: options.model,
          location: options.location,
          systemInstruction: staticPrefix,
          declarations: canonicalTools,
          ttlSeconds,
          displayName,
        });
        if (!res?.name) {
          failedUntil.set(cacheKey, now() + FAILURE_COOLDOWN_MS);
          return;
        }
        failedUntil.delete(cacheKey);
        const expiresAtMs = res.expireTimeMs ?? now() + ttlSeconds * 1000;
        setBoundedEntry(entries, cacheKey, { resourceName: res.name, expiresAtMs });
        log.info(
          {
            model: options.model,
            location: options.location,
            toolCount: canonicalTools.length,
            staticChars: staticPrefix.length,
          },
          'Vertex explicit context cache created'
        );
      } catch (err: unknown) {
        failedUntil.set(cacheKey, now() + FAILURE_COOLDOWN_MS);
        log.warn(
          { model: options.model, location: options.location, error: String(err) },
          'Vertex explicit context cache creation failed; continuing with implicit caching'
        );
      } finally {
        inFlight.delete(cacheKey);
      }
    })();
    inFlight.set(cacheKey, promise);
  };

  llmInstance.chat = ((opts: CacheChatOptions): unknown => {
    if (!llmContextCacheEnabled(options.env)) return originalChat(opts);
    if (opts.extraKwargs && 'cachedContent' in opts.extraKwargs) return originalChat(opts);

    const { text: systemText, leadingCount } = extractLeadingSystemText(opts.chatCtx);
    if (!systemText) return originalChat(opts);

    const { staticPrefix, volatileSuffix } = splitStablePrefixAndVolatileSuffix(systemText);
    if (staticPrefix.length < minStaticChars) return originalChat(opts);

    const canonicalTools = canonicalizeDeclarations(extractDeclarations(opts));
    const fp = computePrefixFingerprint({ staticPrefix, declarations: canonicalTools });
    const cacheKey = `${options.model}:${options.location}:${fp.prefixSha256}`;

    const existing = entries.get(cacheKey);
    if (!existing || existing.expiresAtMs - EXPIRY_SAFETY_MS <= now()) {
      if (existing) entries.delete(cacheKey);
      scheduleWarm(cacheKey, staticPrefix, canonicalTools);
      return originalChat(opts);
    }

    lastUsedCacheKey = cacheKey;
    log.debug(
      {
        model: options.model,
        cacheKeyPrefix: fp.prefixSha256.slice(0, 12),
        staticChars: staticPrefix.length,
        volatileChars: volatileSuffix.length,
        toolCount: canonicalTools.length,
      },
      'Vertex explicit context cache hit'
    );
    const cachedOpts: CacheChatOptions = {
      ...opts,
      chatCtx: buildCachedChatContext(opts.chatCtx, leadingCount, volatileSuffix),
      toolCtx: undefined,
      geminiTools: undefined,
      extraKwargs: {
        ...opts.extraKwargs,
        cachedContent: existing.resourceName,
      },
    };
    return originalChat(cachedOpts);
  }) as T['chat'];

  return llmInstance;
}
