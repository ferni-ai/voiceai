/**
 * Regression tests for Wave 2A:
 * - Explicit Vertex `cachedContent` live LLM wrapper (`explicit-cache-llm.ts`)
 * - Flag-off passthrough, cache warm-on-miss, cache hit (leading system + tools stripped,
 *   volatile suffix relocated, mid-call system notes preserved), `parametersJsonSchema`
 *   tool extraction, and `llm_error` 404 eviction fallback on `llmInstance`.
 */
import { EventEmitter } from 'node:events';
import { llm } from '@livekit/agents';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { ExplicitCacheToolDeclaration } from '../explicit-cache-context.js';
import { attachExplicitContextCache } from '../explicit-cache-llm.js';

interface RecordedChatOpts {
  chatCtx: llm.ChatContext;
  toolCtx?: llm.ToolContext;
  geminiTools?: unknown;
  extraKwargs?: Record<string, unknown>;
}

class FakeLlm extends EventEmitter {
  readonly calls: RecordedChatOpts[] = [];

  chat(opts: RecordedChatOpts): { readonly id: number } {
    this.calls.push(opts);
    return { id: this.calls.length };
  }
}

function makeChatContext(
  systemText: string,
  userText: string,
  midCallSystemText?: string
): llm.ChatContext {
  const ctx = new llm.ChatContext();
  ctx.addMessage({ role: 'system', content: systemText });
  ctx.addMessage({ role: 'user', content: userText });
  if (midCallSystemText) {
    ctx.addMessage({ role: 'system', content: midCallSystemText });
  }
  return ctx;
}

const STATIC_PROMPT =
  'You are Ferni, a warm and grounded voice companion. '.repeat(20) +
  '\n\n## Current Time\nToday is 2026-12-12 10:00 AM.\nCaller name: Sam Rivera.';

describe('attachExplicitContextCache', () => {
  it('passes through untouched when LLM_CONTEXT_CACHE is off', () => {
    const fake = new FakeLlm();
    const createCache = vi.fn();
    attachExplicitContextCache(fake, {
      model: 'gemini-3.5-flash',
      location: 'global',
      env: { LLM_CONTEXT_CACHE: 'off' },
      minStaticChars: 100,
      createCache,
    });

    const ctx = makeChatContext(STATIC_PROMPT, 'Hey Ferni');
    fake.chat({ chatCtx: ctx, geminiTools: { functionDeclarations: [{ name: 'recall' }] } });

    expect(createCache).not.toHaveBeenCalled();
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0]?.extraKwargs?.cachedContent).toBeUndefined();
    expect(
      fake.calls[0]?.chatCtx.items.some((i) => i.type === 'message' && i.role === 'system')
    ).toBe(true);
  });

  it('warms cache with parametersJsonSchema, strips only leading system messages, and preserves mid-call system notes', async () => {
    const fake = new FakeLlm();
    const createCache = vi.fn(
      async (_input: {
        systemInstruction: string;
        declarations: ExplicitCacheToolDeclaration[];
      }) => ({
        name: 'projects/johnb-2025/locations/global/cachedContents/cache-123',
        expireTimeMs: 10_000_000,
      })
    );
    attachExplicitContextCache(fake, {
      model: 'gemini-3.5-flash',
      location: 'global',
      env: { LLM_CONTEXT_CACHE: 'on' },
      minStaticChars: 100,
      now: () => 1_000_000,
      createCache,
    });

    const toolCtx = llm.toToolContext({
      z_tool: llm.tool({
        description: 'search memory',
        parameters: z.object({ query: z.string() }),
        execute: async () => 'ok',
      }),
      a_empty: llm.tool({
        description: 'no args tool',
        parameters: z.object({}),
        execute: async () => 'ok',
      }),
    });

    // Turn 1: miss -> passes through immediately without blocking, kicks off background createCache
    fake.chat({
      chatCtx: makeChatContext(STATIC_PROMPT, 'Turn 1', '[Safety note: caller sounds tired]'),
      toolCtx,
    });
    expect(fake.calls[0]?.extraKwargs?.cachedContent).toBeUndefined();
    expect(createCache).toHaveBeenCalledTimes(1);
    const createdReq = createCache.mock.calls[0]?.[0];
    expect(createdReq?.systemInstruction).not.toContain('2026-12-12');
    expect(createdReq?.systemInstruction).not.toContain('caller sounds tired');
    expect(createdReq?.declarations.map((d) => d.name)).toEqual(['a_empty', 'z_tool']);
    // Empty object schema omitted; non-empty schema placed on parametersJsonSchema (never raw parameters)
    expect(createdReq?.declarations[0]?.parametersJsonSchema).toBeUndefined();
    expect(createdReq?.declarations[0]?.parameters).toBeUndefined();
    expect(createdReq?.declarations[1]?.parameters).toBeUndefined();
    expect(createdReq?.declarations[1]?.parametersJsonSchema).toMatchObject({
      type: 'object',
      properties: { query: { type: 'string' } },
    });

    // Let background cache creation settle
    await Promise.resolve();
    await Promise.resolve();

    // Turn 2: hit -> attaches cachedContent, drops leading system + tools, preserves mid-call system note
    fake.chat({
      chatCtx: makeChatContext(STATIC_PROMPT, 'Turn 2', '[Recall: sister is Maya]'),
      toolCtx,
      extraKwargs: { labels: { env: 'dev' } },
    });
    expect(fake.calls).toHaveLength(2);
    expect(fake.calls[1]?.extraKwargs).toEqual({
      labels: { env: 'dev' },
      cachedContent: 'projects/johnb-2025/locations/global/cachedContents/cache-123',
    });
    expect(fake.calls[1]?.toolCtx).toBeUndefined();
    expect(fake.calls[1]?.geminiTools).toBeUndefined();
    const roles = fake.calls[1]!.chatCtx.items.map((i) => (i.type === 'message' ? i.role : i.type));
    expect(roles).toEqual(['user', 'user', 'user']);
    const firstMsg = fake.calls[1]!.chatCtx.items[0] as { textContent?: string };
    expect(firstMsg.textContent).toContain('2026-12-12');
    const midCallMsg = fake.calls[1]!.chatCtx.items[2] as { textContent?: string };
    expect(midCallMsg.textContent).toContain('sister is Maya');

    // End-to-end provider format check: zero systemMessages (never dropped alongside cachedContent)
    // and the mid-call recall/safety note lands inside Google turns.
    const [turns, extra] = await fake.calls[1]!.chatCtx.toProviderFormat('google');
    expect('systemMessages' in extra ? extra.systemMessages : null).toBeNull();
    expect(JSON.stringify(turns)).toContain('sister is Maya');
  });

  it('evicts cached entry on llm_error 404/NOT_FOUND emitted on llmInstance', async () => {
    const fake = new FakeLlm();
    const createCache = vi.fn(async () => ({
      name: 'projects/johnb-2025/locations/global/cachedContents/cache-evict',
      expireTimeMs: 10_000_000,
    }));
    attachExplicitContextCache(fake, {
      model: 'gemini-3.5-flash',
      location: 'global',
      env: { LLM_CONTEXT_CACHE: 'on' },
      minStaticChars: 100,
      now: () => 1_000_000,
      createCache,
    });

    // Miss -> create
    fake.chat({ chatCtx: makeChatContext(STATIC_PROMPT, 'Turn 1') });
    await Promise.resolve();
    await Promise.resolve();

    // Hit -> emit `@livekit/agents` llm_error payload on llmInstance (not on stream)
    fake.chat({ chatCtx: makeChatContext(STATIC_PROMPT, 'Turn 2') });
    expect(fake.calls[1]?.extraKwargs?.cachedContent).toBe(
      'projects/johnb-2025/locations/global/cachedContents/cache-evict'
    );
    fake.emit('error', {
      type: 'llm_error',
      error: new Error('404 NOT_FOUND: cachedContent expired'),
    });

    // Turn 3 -> evicted, falls back to uncached turn & schedules re-warm
    fake.chat({ chatCtx: makeChatContext(STATIC_PROMPT, 'Turn 3') });
    expect(fake.calls[2]?.extraKwargs?.cachedContent).toBeUndefined();
    expect(createCache).toHaveBeenCalledTimes(2);
  });
});
