/**
 * Live Vertex explicit context caching wrapper for `@livekit/agents-plugin-google` LLMs.
 *
 * When `LLM_CONTEXT_CACHE=on`, separates leading system prompt text into an immutable
 * static prefix and volatile suffix (`prefix-cache.ts`), fingerprints
 * `(model, location, tools, prefix)`, and creates a Vertex `CachedContent` resource
 * asynchronously in the background. Once ready, subsequent turns attach
 * `extraKwargs.cachedContent`, strip only the leading `system` messages and tool
 * declarations (which Vertex rejects alongside `cachedContent`), preserve any mid-call
 * `system` recall/safety messages in-place, and relocate any volatile suffix into a
 * leading `user` context message so live turn/date/caller details remain intact. If
 * `llmInstance` emits an `llm_error` with 404/NOT_FOUND, the entry is evicted so the
 * next turn falls back seamlessly to implicit caching.
 *
 * @module agents/model-provider/explicit-cache-llm
 */

import { llm } from '@livekit/agents';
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

export interface ExplicitCacheToolDeclaration extends PrefixToolDeclaration {
  parametersJsonSchema?: unknown;
}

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

function isSystemMessage(item: unknown): boolean {
  if (!item || typeof item !== 'object') return false;
  const candidate = item as { type?: string; role?: string };
  return candidate.type === 'message' && candidate.role === 'system';
}

function countLeadingSystemItems(chatCtx: llm.ChatContext): number {
  let count = 0;
  for (const item of chatCtx.items) {
    if (!isSystemMessage(item)) break;
    count += 1;
  }
  return count;
}

function extractLeadingSystemText(chatCtx: llm.ChatContext): {
  text: string;
  leadingCount: number;
} {
  const leadingCount = countLeadingSystemItems(chatCtx);
  const parts: string[] = [];
  for (let i = 0; i < leadingCount; i += 1) {
    const text = extractMessageText(chatCtx.items[i]).trim();
    if (text) parts.push(text);
  }
  return { text: parts.join('\n\n'), leadingCount };
}

function isEmptyObjectSchema(jsonSchema: unknown): boolean {
  if (jsonSchema == null || typeof jsonSchema !== 'object') return false;
  const schema = jsonSchema as {
    type?: unknown;
    properties?: Record<string, unknown> | null;
    additionalProperties?: unknown;
  };
  return (
    schema.type === 'object' &&
    (schema.properties == null || Object.keys(schema.properties).length === 0) &&
    !schema.additionalProperties
  );
}

function canonicalizeJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalizeJson);
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      const entry = record[key];
      if (entry !== undefined) sorted[key] = canonicalizeJson(entry);
    }
    return sorted;
  }
  return value;
}

function extractDeclarations(opts: CacheChatOptions): ExplicitCacheToolDeclaration[] {
  const prebuilt = opts.geminiTools as
    { functionDeclarations?: ExplicitCacheToolDeclaration[] } | undefined;
  if (Array.isArray(prebuilt?.functionDeclarations) && prebuilt.functionDeclarations.length > 0) {
    return prebuilt.functionDeclarations.map((decl) => ({
      ...decl,
      ...(decl.parametersJsonSchema !== undefined && {
        parametersJsonSchema: canonicalizeJson(decl.parametersJsonSchema),
      }),
    }));
  }
  const toolCtx = llm.toToolContext(opts.toolCtx);
  if (!toolCtx) return [];
  const entries = llm.sortedToolEntries(toolCtx);
  return entries.map(([name, tool]) => {
    const jsonSchema = llm.toJsonSchema(tool.parameters, false);
    const decl: ExplicitCacheToolDeclaration = {
      name,
      description: tool.description,
    };
    if (!isEmptyObjectSchema(jsonSchema)) {
      decl.parametersJsonSchema = canonicalizeJson(jsonSchema);
    }
    return decl;
  });
}

function buildCachedChatContext(
  chatCtx: llm.ChatContext,
  leadingSystemCount: number,
  volatileSuffix: string
): llm.ChatContext {
  const next = new llm.ChatContext();
  if (volatileSuffix.trim()) {
    next.addMessage({
      role: 'user',
      content: `[Current session context]\n${volatileSuffix.trim()}`,
    });
  }
  for (let i = leadingSystemCount; i < chatCtx.items.length; i += 1) {
    const item = chatCtx.items[i];
    if (item !== undefined) next.items.push(item);
  }
  return next;
}

function extractErrorText(ev: unknown): string {
  if (ev instanceof Error) return ev.message;
  if (ev && typeof ev === 'object' && 'error' in ev) {
    const inner = (ev as { error?: unknown }).error;
    if (inner instanceof Error) return inner.message;
    if (inner !== undefined) return String(inner);
  }
  return String(ev);
}

function isCacheNotFoundError(ev: unknown): boolean {
  const text = extractErrorText(ev);
  return /\b404\b|NOT_FOUND|cachedContent|CachedContent/i.test(text);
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

function hasErrorListener(
  target: object
): target is { on: (event: string, listener: (ev: unknown) => void) => void } {
  return 'on' in target && typeof (target as { on?: unknown }).on === 'function';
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
