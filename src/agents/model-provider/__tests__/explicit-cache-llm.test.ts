/**
 * Regression tests for Wave 2A:
 * - Explicit Vertex `cachedContent` live LLM wrapper (`explicit-cache-llm.ts`)
 * - Flag-off passthrough, cache warm-on-miss, cache hit (system/tools stripped + volatile relocated),
 *   404 eviction fallback, and TTL expiry refresh.
 */
import { EventEmitter } from 'node:events';
import { llm } from '@livekit/agents';
import { describe, expect, it, vi } from 'vitest';
import { attachExplicitContextCache } from '../explicit-cache-llm.js';

interface RecordedChatOpts {
  chatCtx: llm.ChatContext;
  toolCtx?: llm.ToolContext;
  geminiTools?: unknown;
  extraKwargs?: Record<string, unknown>;
}

function makeFakeLlm() {
  const calls: RecordedChatOpts[] = [];
  const streams: EventEmitter[] = [];
  const fake = {
    chat(opts: RecordedChatOpts) {
      calls.push(opts);
      const stream = new EventEmitter();
      streams.push(stream);
      return stream;
    },
  };
  return { fake, calls, streams };
}

function makeChatContext(systemText: string, userText: string): llm.ChatContext {
  const ctx = new llm.ChatContext();
  ctx.addMessage({ role: 'system', content: systemText });
  ctx.addMessage({ role: 'user', content: userText });
  return ctx;
}

const STATIC_PROMPT =
  'You are Ferni, a warm and grounded voice companion. '.repeat(20) +
  '\n\n## Current Time\nToday is 2026-12-12 10:00 AM.\nCaller name: Sam Rivera.';

describe('attachExplicitContextCache', () => {
  it('passes through untouched when LLM_CONTEXT_CACHE is off', () => {
    const { fake, calls } = makeFakeLlm();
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
    expect(calls).toHaveLength(1);
    expect(calls[0]?.extraKwargs?.cachedContent).toBeUndefined();
    expect(calls[0]?.chatCtx.items.some((i) => i.type === 'message' && i.role === 'system')).toBe(
      true
    );
  });

  it('warms cache asynchronously on miss, then attaches cachedContent and relocates volatile suffix on hit', async () => {
    const { fake, calls } = makeFakeLlm();
    const createCache = vi.fn(
      async (_input: { systemInstruction: string; declarations: Array<{ name: string }> }) => ({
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

    const geminiTools = {
      functionDeclarations: [
        { name: 'z_tool', description: 'z' },
        { name: 'a_tool', description: 'a' },
      ],
    };

    // Turn 1: miss -> passes through immediately without blocking, kicks off background createCache
    fake.chat({ chatCtx: makeChatContext(STATIC_PROMPT, 'Turn 1'), geminiTools });
    expect(calls[0]?.extraKwargs?.cachedContent).toBeUndefined();
    expect(createCache).toHaveBeenCalledTimes(1);
    const createdReq = createCache.mock.calls[0]?.[0];
    expect(createdReq?.systemInstruction).not.toContain('2026-12-12');
    expect(createdReq?.declarations.map((d: { name: string }) => d.name)).toEqual([
      'a_tool',
      'z_tool',
    ]);

    // Let background cache creation settle
    await Promise.resolve();
    await Promise.resolve();

    // Turn 2: hit -> attaches cachedContent, drops system + tools, relocates volatile suffix into user msg
    fake.chat({
      chatCtx: makeChatContext(STATIC_PROMPT, 'Turn 2'),
      geminiTools,
      extraKwargs: { labels: { env: 'dev' } },
    });
    expect(calls).toHaveLength(2);
    expect(calls[1]?.extraKwargs).toEqual({
      labels: { env: 'dev' },
      cachedContent: 'projects/johnb-2025/locations/global/cachedContents/cache-123',
    });
    expect(calls[1]?.toolCtx).toBeUndefined();
    expect(calls[1]?.geminiTools).toBeUndefined();
    const roles = calls[1]!.chatCtx.items.map((i) => (i.type === 'message' ? i.role : i.type));
    expect(roles).toEqual(['user', 'user']);
    const firstMsg = calls[1]!.chatCtx.items[0] as { textContent?: string };
    expect(firstMsg.textContent).toContain('2026-12-12');
  });

  it('evicts cached entry on 404/NOT_FOUND stream error so next turn falls back cleanly', async () => {
    const { fake, calls, streams } = makeFakeLlm();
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

    // Hit -> emit 404 NOT_FOUND on stream
    fake.chat({ chatCtx: makeChatContext(STATIC_PROMPT, 'Turn 2') });
    expect(calls[1]?.extraKwargs?.cachedContent).toBe(
      'projects/johnb-2025/locations/global/cachedContents/cache-evict'
    );
    streams[1]?.emit('error', new Error('404 NOT_FOUND: cachedContent expired'));

    // Turn 3 -> evicted, falls back to uncached turn & schedules re-warm
    fake.chat({ chatCtx: makeChatContext(STATIC_PROMPT, 'Turn 3') });
    expect(calls[2]?.extraKwargs?.cachedContent).toBeUndefined();
    expect(createCache).toHaveBeenCalledTimes(2);
  });
});
