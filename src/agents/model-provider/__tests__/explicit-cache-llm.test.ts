/**
 * Regression tests for Wave 2A:
 * - Explicit Vertex `cachedContent` live LLM wrapper (`explicit-cache-llm.ts`)
 * - Flag-off passthrough, cache warm-on-miss, cache hit (leading system + tools stripped,
 *   volatile suffix relocated, mid-call system notes preserved), `parametersJsonSchema`
 *   tool extraction, and `llm_error` 404 eviction fallback on `llmInstance`.
 */
import { EventEmitter } from 'node:events';
import { llm } from '@livekit/agents';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { warmPromptCache } from '../cache-warm.js';
import type { ExplicitCacheToolDeclaration } from '../explicit-cache-context.js';
import {
  attachExplicitContextCache,
  getExplicitCacheOutcome,
  type ExplicitCacheOutcomeRecord,
} from '../explicit-cache-llm.js';
import {
  ExplicitContextCacheRegistry,
  prewarmExplicitContextCache,
  resetExplicitCacheRegistryForTests,
} from '../explicit-cache-registry.js';
import { HedgedLLM } from '../hedged-llm.js';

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
  beforeEach(() => {
    resetExplicitCacheRegistryForTests();
  });

  afterEach(() => {
    resetExplicitCacheRegistryForTests();
  });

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

  it('shares Vertex explicit caches across sessions on the same worker for zero-cold Turn 1', async () => {
    let clock = 1_000_000;
    const createCache = vi.fn(async () => ({
      name: 'projects/johnb-2025/locations/global/cachedContents/shared-cache-1',
      expireTimeMs: clock + 45 * 60_000,
    }));
    const baseOpts = {
      model: 'gemini-3.5-flash',
      location: 'global',
      env: { LLM_CONTEXT_CACHE: 'on' },
      minStaticChars: 100,
      now: () => clock,
      createCache,
    };

    const s1 = attachExplicitContextCache(new FakeLlm(), baseOpts);
    const ctx1 = makeChatContext(STATIC_PROMPT, 'Session 1 Turn 1');
    s1.chat({ chatCtx: ctx1 });
    expect(getExplicitCacheOutcome(ctx1)?.outcome).toBe('miss_creating');
    await Promise.resolve();
    await Promise.resolve();

    // Brand-new session LLM hits immediately on Turn 1!
    clock += 12_500;
    const s2 = attachExplicitContextCache(new FakeLlm(), baseOpts);
    const ctx2 = makeChatContext(STATIC_PROMPT, 'Session 2 Turn 1');
    s2.chat({ chatCtx: ctx2 });
    expect(createCache).toHaveBeenCalledTimes(1);
    expect(s2.calls[0]?.extraKwargs?.cachedContent).toBe(
      'projects/johnb-2025/locations/global/cachedContents/shared-cache-1'
    );
    expect(getExplicitCacheOutcome(ctx2)).toMatchObject({ outcome: 'hit', resourceAgeMs: 12_500 });
    expect(getExplicitCacheOutcome(ctx2)?.prefixHashPrefix).toMatch(/^[0-9a-f]{12}$/);
  });

  it('refreshes TTL via caches.update when remaining TTL drops below 5 minutes on active calls', async () => {
    let clock = 1_000_000;
    const registry = new ExplicitContextCacheRegistry({ maxEntries: 8, now: () => clock });
    const createCache = vi.fn(async () => ({
      name: 'projects/johnb-2025/locations/global/cachedContents/sliding-ttl',
      expireTimeMs: clock + 10 * 60_000,
    }));
    const updateCache = vi.fn(async () => ({ expireTimeMs: clock + 45 * 60_000 }));
    const fake = attachExplicitContextCache(new FakeLlm(), {
      model: 'gemini-3.5-flash',
      location: 'global',
      env: { LLM_CONTEXT_CACHE: 'on' },
      minStaticChars: 100,
      ttlSeconds: 2700,
      now: () => clock,
      registry,
      createCache,
      updateCache,
    });

    fake.chat({ chatCtx: makeChatContext(STATIC_PROMPT, 'Turn 1') });
    await Promise.resolve();
    await Promise.resolve();

    clock += 2 * 60_000; // 8 min left -> no refresh
    fake.chat({ chatCtx: makeChatContext(STATIC_PROMPT, 'Turn 2') });
    await Promise.resolve();
    expect(updateCache).not.toHaveBeenCalled();

    clock += 4 * 60_000; // 4 min left (< 5 min) -> sliding TTL refresh
    fake.chat({ chatCtx: makeChatContext(STATIC_PROMPT, 'Turn 3') });
    await Promise.resolve();
    await Promise.resolve();
    expect(updateCache).toHaveBeenCalledWith({
      name: 'projects/johnb-2025/locations/global/cachedContents/sliding-ttl',
      location: 'global',
      ttlSeconds: 2700,
    });

    clock += 10 * 60_000; // past original expiry, still hits thanks to sliding refresh
    fake.chat({ chatCtx: makeChatContext(STATIC_PROMPT, 'Turn 4') });
    expect(fake.calls[3]?.extraKwargs?.cachedContent).toBe(
      'projects/johnb-2025/locations/global/cachedContents/sliding-ttl'
    );
  });

  it('deduplicates inFlight creations, enforces LRU maxEntries, and applies failure cooldown', async () => {
    let clock = 1_000_000;
    let resolveCreate!: (val: { name: string; expireTimeMs: number }) => void;
    const createCache = vi.fn(
      () =>
        new Promise<{ name: string; expireTimeMs: number }>((r) => {
          resolveCreate = r;
        })
    );
    const registry = new ExplicitContextCacheRegistry({
      maxEntries: 2,
      failureCooldownMs: 60_000,
      now: () => clock,
    });
    const warmReq = (
      k: string,
      ch: string,
      fn: () => Promise<{ name: string; expireTimeMs: number }>
    ) =>
      registry.ensureWarm({
        cacheKey: k,
        model: 'gemini-3.5-flash',
        location: 'global',
        prefixSha256: ch.repeat(64),
        staticPrefix: ch.repeat(200),
        canonicalTools: [],
        createCache: fn,
      });

    const [p1, p2] = [warmReq('k1', 'a', createCache), warmReq('k1', 'a', createCache)];
    expect(createCache).toHaveBeenCalledTimes(1);
    resolveCreate({ name: 'res-1', expireTimeMs: clock + 600_000 });
    expect((await Promise.all([p1, p2])).map((e) => e?.resourceName)).toEqual(['res-1', 'res-1']);

    await warmReq('k2', 'b', async () => ({ name: 'res-2', expireTimeMs: clock + 600_000 }));
    expect(registry.get('k1', clock)?.resourceName).toBe('res-1'); // LRU touch k1
    await warmReq('k3', 'c', async () => ({ name: 'res-3', expireTimeMs: clock + 600_000 }));
    expect([
      registry.size,
      registry.get('k1', clock)?.resourceName,
      registry.get('k2', clock),
      registry.get('k3', clock)?.resourceName,
    ]).toEqual([2, 'res-1', null, 'res-3']);

    const failingCreate = vi.fn(async () => {
      throw new Error('quota exceeded');
    });
    const outcomes: ExplicitCacheOutcomeRecord[] = [];
    const failLlm = attachExplicitContextCache(new FakeLlm(), {
      model: 'gemini-3.5-flash',
      location: 'global',
      env: { LLM_CONTEXT_CACHE: 'on' },
      minStaticChars: 100,
      now: () => clock,
      registry,
      createCache: failingCreate,
      onOutcome: (r) => outcomes.push(r),
    });
    failLlm.chat({ chatCtx: makeChatContext(STATIC_PROMPT, 'Fail 1') });
    await Promise.resolve();
    await Promise.resolve();
    failLlm.chat({ chatCtx: makeChatContext(STATIC_PROMPT, 'Fail 2') });
    expect(failingCreate).toHaveBeenCalledTimes(1);
    expect(outcomes.map((o) => o.outcome)).toEqual(['miss_creating', 'error']);
    clock += 61_000;
    failLlm.chat({ chatCtx: makeChatContext(STATIC_PROMPT, 'Retry 3') });
    expect(failingCreate).toHaveBeenCalledTimes(2);
  });

  it('prewarms Vertex CachedContent directly via warmPromptCache without burning an uncached inference', async () => {
    const createCache = vi.fn(async () => ({
      name: 'projects/johnb-2025/locations/global/cachedContents/prewarmed-1',
      expireTimeMs: Date.now() + 45 * 60_000,
    }));
    class WarmableLlm extends llm.LLM {
      readonly calls: RecordedChatOpts[] = [];
      label(): string {
        return 'gemini-3.5-flash';
      }
      chat(opts: Parameters<llm.LLM['chat']>[0]): llm.LLMStream {
        this.calls.push(opts as unknown as RecordedChatOpts);
        return {
          close: () => undefined,
          async *[Symbol.asyncIterator]() {
            yield { id: '1', delta: { role: 'assistant', content: 'ok' } };
          },
        } as unknown as llm.LLMStream;
      }
    }
    const primary = attachExplicitContextCache(new WarmableLlm(), {
      model: 'gemini-3.5-flash',
      location: 'global',
      env: { LLM_CONTEXT_CACHE: 'on' },
      minStaticChars: 100,
      createCache,
    });
    const backup = new WarmableLlm();
    const chatCtx = new llm.ChatContext();
    chatCtx.addMessage({ role: 'system', content: STATIC_PROMPT });
    const toolCtx = new llm.ToolContext({
      quickTimer: llm.tool({ description: 'Set a timer', execute: async () => 'ok' }),
    });
    await warmPromptCache(
      {
        llm: new HedgedLLM(primary, backup, 1300),
        userData: {},
        currentAgent: { chatCtx, toolCtx },
      },
      { LLM_CONTEXT_CACHE: 'on' }
    );
    expect(createCache).toHaveBeenCalledTimes(1);
    expect(primary.calls).toHaveLength(0);
    expect(backup.calls).toHaveLength(0);

    const turn1Ctx = makeChatContext(STATIC_PROMPT, 'Hey Ferni');
    primary.chat({ chatCtx: turn1Ctx, toolCtx });
    expect(primary.calls[0]?.extraKwargs?.cachedContent).toBe(
      'projects/johnb-2025/locations/global/cachedContents/prewarmed-1'
    );
    expect(getExplicitCacheOutcome(turn1Ctx)?.outcome).toBe('hit');
    const second = await prewarmExplicitContextCache({
      model: 'gemini-3.5-flash',
      location: 'global',
      chatCtx,
      toolCtx,
      env: { LLM_CONTEXT_CACHE: 'on' },
      minStaticChars: 100,
      createCache,
    });
    expect(second.status).toBe('hit');
    expect(createCache).toHaveBeenCalledTimes(1);
  });
});
