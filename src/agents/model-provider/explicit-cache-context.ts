/**
 * Pure ChatContext & Vertex function-declaration helpers for `explicit-cache-llm.ts`.
 *
 * Keeps system-prefix extraction, mid-call system/developer note framing, canonical
 * `parametersJsonSchema` serialization, and 404/NOT_FOUND error matching isolated
 * from the stateful Vertex cache lifecycle wrapper.
 *
 * @module agents/model-provider/explicit-cache-context
 */

import { llm } from '@livekit/agents';
import { getGeminiClient } from '../../config/gemini-config.js';
import { carryNativeAudioIn } from './native-audio-in.js';
import { canonicalizeJsonValue, type PrefixToolDeclaration } from './prefix-cache.js';

export type ExplicitCacheToolDeclaration = PrefixToolDeclaration;

interface VertexCacheArgs {
  model: string;
  location: string;
  systemInstruction: string;
  declarations: ExplicitCacheToolDeclaration[];
  ttlSeconds: number;
  displayName: string;
}

export type CreateVertexCacheFn = (
  input: VertexCacheArgs
) => Promise<{ name: string; expireTimeMs?: number } | null>;

export type UpdateVertexCacheFn = (input: {
  name: string;
  location: string;
  ttlSeconds: number;
}) => Promise<{ expireTimeMs?: number } | null>;

interface VertexCachesClient {
  caches?: {
    create?: (req: Record<string, unknown>) => Promise<{ name?: string; expireTime?: string }>;
    update?: (req: Record<string, unknown>) => Promise<{ name?: string; expireTime?: string }>;
  };
}

const parseExpiry = (iso?: string): number | undefined => {
  const ms = iso ? Date.parse(iso) : Number.NaN;
  return Number.isFinite(ms) ? ms : undefined;
};

export async function createVertexCacheDefault(
  input: VertexCacheArgs
): Promise<{ name: string; expireTimeMs?: number } | null> {
  const client = (await getGeminiClient(input.location)) as VertexCachesClient | null;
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
  return created?.name
    ? { name: created.name, expireTimeMs: parseExpiry(created.expireTime) }
    : null;
}

export async function updateVertexCacheDefault(input: {
  name: string;
  location: string;
  ttlSeconds: number;
}): Promise<{ expireTimeMs?: number } | null> {
  const client = (await getGeminiClient(input.location)) as VertexCachesClient | null;
  if (!client?.caches?.update) return null;
  const updated = await client.caches.update({
    name: input.name,
    config: { ttl: `${input.ttlSeconds}s` },
  });
  return { expireTimeMs: parseExpiry(updated?.expireTime) };
}

export interface CacheChatOptions {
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

function isSystemOrDeveloperMessage(item: unknown): boolean {
  if (!item || typeof item !== 'object') return false;
  const candidate = item as { type?: string; role?: string };
  return (
    candidate.type === 'message' && (candidate.role === 'system' || candidate.role === 'developer')
  );
}

export function extractLeadingSystemText(chatCtx: llm.ChatContext): {
  text: string;
  leadingCount: number;
} {
  let leadingCount = 0;
  for (const item of chatCtx.items) {
    if (!isSystemOrDeveloperMessage(item)) break;
    leadingCount += 1;
  }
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

export function extractDeclarations(
  opts: Pick<CacheChatOptions, 'toolCtx' | 'geminiTools'>
): ExplicitCacheToolDeclaration[] {
  const prebuilt = opts.geminiTools as
    { functionDeclarations?: ExplicitCacheToolDeclaration[] } | undefined;
  if (Array.isArray(prebuilt?.functionDeclarations) && prebuilt.functionDeclarations.length > 0) {
    return prebuilt.functionDeclarations.map((decl) => ({
      ...decl,
      ...(decl.parameters !== undefined && {
        parameters: canonicalizeJsonValue(decl.parameters),
      }),
      ...(decl.parametersJsonSchema !== undefined && {
        parametersJsonSchema: canonicalizeJsonValue(decl.parametersJsonSchema),
      }),
    }));
  }
  const toolCtx = llm.toToolContext(opts.toolCtx);
  if (!toolCtx) return [];
  return llm.sortedToolEntries(toolCtx).map(([name, tool]) => {
    const jsonSchema = llm.toJsonSchema(tool.parameters, false);
    const decl: ExplicitCacheToolDeclaration = { name, description: tool.description };
    if (!isEmptyObjectSchema(jsonSchema)) {
      decl.parametersJsonSchema = canonicalizeJsonValue(jsonSchema);
    }
    return decl;
  });
}

export function buildCachedChatContext(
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
    if (item === undefined) continue;
    // After stripping the leading system prompt, any remaining mid-call system/developer
    // message (safety/crisis overrides, recall notes) would otherwise become the first
    // system message and be dropped by `@livekit/agents-plugin-google` when `cachedContent`
    // is set. Convert mid-call instructions to framed user turns so Gemini always sees them.
    if (isSystemOrDeveloperMessage(item)) {
      const text = extractMessageText(item).trim();
      if (text) {
        next.addMessage({
          role: 'user',
          content: `New instructions received. Apply them carefully:\n${text}`,
        });
      }
      continue;
    }
    next.items.push(item);
  }
  carryNativeAudioIn(chatCtx, next);
  return next;
}

export function extractErrorText(ev: unknown): string {
  if (ev instanceof Error) return ev.message;
  if (ev && typeof ev === 'object' && 'error' in ev) {
    const inner = (ev as { error?: unknown }).error;
    if (inner instanceof Error) return inner.message;
    if (inner !== undefined) return String(inner);
  }
  return String(ev);
}

export function isCacheNotFoundError(ev: unknown): boolean {
  return /\b404\b|NOT_FOUND|cachedContent|CachedContent/i.test(extractErrorText(ev));
}

export function hasErrorListener(
  target: object
): target is { on: (event: string, listener: (ev: unknown) => void) => void } {
  return 'on' in target && typeof (target as { on?: unknown }).on === 'function';
}
