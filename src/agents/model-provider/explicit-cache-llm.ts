/**
 * Live Vertex explicit context caching wrapper for `@livekit/agents-plugin-google` LLMs.
 *
 * When `LLM_CONTEXT_CACHE=on`, separates the system prompt into an immutable static prefix
 * and volatile suffix (`prefix-cache.ts`), fingerprints `(model, location, tools, prefix)`,
 * and creates a Vertex `CachedContent` resource asynchronously in the background. Once
 * ready, subsequent turns attach `extraKwargs.cachedContent`, strip `system` messages and
 * tool declarations (which Vertex rejects alongside `cachedContent`), and relocate any
 * volatile suffix into a leading `user` context message so live turn/date/caller details
 * remain intact. If a stream errors with 404/NOT_FOUND, the entry is evicted so the next
 * turn falls back seamlessly to implicit caching.
 *
 * @module agents/model-provider/explicit-cache-llm
 */

import { llm } from '@livekit/agents';
import type * as google from '@livekit/agents-plugin-google';
import { getGeminiClient } from '../../config/gemini-config.js';
import { llmContextCacheEnabled } from '../../config/llm-context-cache-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import {
  canonicalizeDeclarations,
  computePrefixFingerprint,
  splitStablePrefixAndVolatileSuffix,
  type PrefixToolDeclaration,
} from './prefix-cache.js';

const log = createLogger({ module: 'ExplicitCacheLLM' });

const DEFAULT_MIN_STATIC_CHARS = 4000;
const DEFAULT_TTL_SECONDS = 2700; // 45 minutes
const EXPIRY_SAFETY_MS = 60_000;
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
        tools?: Array<{ functionDeclarations: PrefixToolDeclaration[] }>;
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
    declarations: PrefixToolDeclaration[];
    ttlSeconds: number;
    displayName: string;
  }) => Promise<{ name: string; expireTimeMs?: number } | null>;
}

interface CacheChatOptions {
  chatCtx: llm.ChatContext;
  toolCtx?: llm.ToolContext;
  geminiTools?: unknown;
  extraKwargs?: Record<string, unknown>;
  [key: string]: unknown;
}

function extractMessageText(item: unknown): string {
  if (!item || typeof item !== 'object') return '';
  const msg = item as { textContent?: string | null; content?: unknown };
  if (typeof msg.textContent === 'string') return msg.textContent;
  if (typeof msg.content === 'string') return msg.content;
  if (Array.isArray(msg.content)) {
    return msg.content
      .map((part) => (typeof part === 'string' ? part : ''))
      .filter(Boolean)
      .join('\n');
  }
  return '';
}

function extractSystemText(chatCtx: llm.ChatContext): string {
  const parts: string[] = [];
  for (const item of chatCtx.items) {
    if (item.type === 'message' && item.role === 'system') {
      const text = extractMessageText(item).trim();
      if (text) parts.push(text);
    }
  }
  return parts.join('\n\n');
}

function extractDeclarations(opts: CacheChatOptions): PrefixToolDeclaration[] {
  const prebuilt = opts.geminiTools as
    { functionDeclarations?: PrefixToolDeclaration[] } | undefined;
  if (Array.isArray(prebuilt?.functionDeclarations) && prebuilt.functionDeclarations.length > 0) {
    return prebuilt.functionDeclarations;
  }
  const toolCtx = llm.toToolContext(opts.toolCtx);
  if (!toolCtx) return [];
  const entries = llm.sortedToolEntries(toolCtx);
  return entries.map(([name, tool]) => ({
    name,
    description: tool.description,
    parameters: llm.toJsonSchema(tool.parameters, false) as Record<string, unknown>,
  }));
}

function buildCachedChatContext(chatCtx: llm.ChatContext, volatileSuffix: string): llm.ChatContext {
  const nonSystem = chatCtx.items.filter(
    (item) => !(item.type === 'message' && item.role === 'system')
  );
  const next = new llm.ChatContext();
  if (volatileSuffix.trim()) {
    next.addMessage({
      role: 'user',
      content: `[Current session context]\n${volatileSuffix.trim()}`,
    });
  }
  for (const item of nonSystem) {
    next.items.push(item);
  }
  return next;
}

function isCacheNotFoundError(err: unknown): boolean {
  const text = err instanceof Error ? err.message : String(err);
  return /\b404\b|NOT_FOUND|cachedContent|CachedContent/i.test(text);
}

async function createVertexCacheDefault(input: {
  model: string;
  location: string;
  systemInstruction: string;
  declarations: PrefixToolDeclaration[];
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
  const minStaticChars = options.minStaticChars ?? DEFAULT_MIN_STATIC_CHARS;
  const ttlSeconds = options.ttlSeconds ?? DEFAULT_TTL_SECONDS;
  const now = options.now ?? (() => Date.now());
  const createCache = options.createCache ?? createVertexCacheDefault;
  const originalChat = llmInstance.chat.bind(llmInstance) as (opts: CacheChatOptions) => unknown;

  const scheduleWarm = (
    cacheKey: string,
    staticPrefix: string,
    canonicalTools: PrefixToolDeclaration[]
  ): void => {
    if (inFlight.has(cacheKey)) return;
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
        if (!res?.name) return;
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

    const systemText = extractSystemText(opts.chatCtx);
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

    const cachedOpts: CacheChatOptions = {
      ...opts,
      chatCtx: buildCachedChatContext(opts.chatCtx, volatileSuffix),
      toolCtx: undefined,
      geminiTools: undefined,
      extraKwargs: {
        ...opts.extraKwargs,
        cachedContent: existing.resourceName,
      },
    };
    const stream = originalChat(cachedOpts) as Partial<google.LLMStream> & {
      on?: (event: string, listener: (err: unknown) => void) => void;
    };
    if (stream && typeof stream.on === 'function') {
      stream.on('error', (err: unknown) => {
        if (isCacheNotFoundError(err)) {
          entries.delete(cacheKey);
          log.warn(
            { model: options.model, resourceName: existing.resourceName },
            'Evicted expired/missing Vertex explicit cache after stream error'
          );
        }
      });
    }
    return stream;
  }) as T['chat'];

  return llmInstance;
}
