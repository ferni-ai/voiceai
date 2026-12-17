import { describe, expect, it, vi } from 'vitest';
import { llm } from '@livekit/agents';
import { z } from 'zod';
import { FastLaneLLM } from '../fast-lane.js';
import { HedgedLLM } from '../hedged-llm.js';
import { prewarmSharedDeclarations, sharedDeclarationCache } from '../gemini-declarations.js';
import { WARM_SETTLE_MS, armPromptCacheWarm } from '../cache-warm.js';
import { prewarmTurn1Pipeline } from '../turn1-prewarm.js';

class PrewarmProbeLLM extends llm.LLM {
  prewarmCalls = 0;
  constructor(
    readonly name: string,
    private readonly failPrewarm = false
  ) {
    super();
    this.on('error', () => undefined);
  }
  label(): string {
    return this.name;
  }
  prewarm(): void {
    this.prewarmCalls += 1;
    if (this.failPrewarm) throw new Error(`${this.name} prewarm failed`);
  }
  chat(): llm.LLMStream {
    throw new Error('not called during transport prewarm');
  }
}

function makeToolCtx(names: string[]): llm.ToolContext {
  return new llm.ToolContext(
    Object.fromEntries(
      names.map((name) => [
        name,
        llm.tool({
          description: `${name} tool`,
          parameters: z.object({ query: z.string() }),
          execute: async () => 'ok',
        }),
      ])
    )
  );
}

describe('prewarmTurn1Pipeline', () => {
  it('warms LLM transport (through FastLane + Hedged), declarations, TTS, and Vertex clients once per agent', async () => {
    const fastPrimary = new PrewarmProbeLLM('fast-primary');
    const mainPrimary = new PrewarmProbeLLM('main-primary');
    const mainBackup = new PrewarmProbeLLM('main-backup');
    const mainHedged = new HedgedLLM(mainPrimary, mainBackup, 1300);
    const model = new FastLaneLLM(new HedgedLLM(fastPrimary, mainHedged, 900), mainHedged);

    const toolCtx = makeToolCtx(['getWeather', 'setReminder']);
    const session = { llm: model, currentAgent: { toolCtx } };

    const prewarmDeclarations = vi.fn(async () => 2);
    const prewarmTts = vi.fn(async () => undefined);
    const prewarmVertexClient = vi.fn(async () => true);
    const prewarmGenAiClient = vi.fn(async () => ({ ok: true }));

    const first = await prewarmTurn1Pipeline(
      session,
      {},
      { prewarmDeclarations, prewarmTts, prewarmVertexClient, prewarmGenAiClient }
    );
    expect(first.ran).toBe(true);
    expect(first.llmWarmed).toBe(true);
    expect(first.declarations).toBe(2);
    expect(first.ttsWarmed).toBe(true);
    expect(first.vertexWarmed).toBe(true);
    expect(first.genaiWarmed).toBe(true);
    expect(fastPrimary.prewarmCalls).toBe(1);
    expect(mainPrimary.prewarmCalls).toBe(1);
    expect(mainBackup.prewarmCalls).toBe(1);
    expect(prewarmDeclarations).toHaveBeenCalledWith(toolCtx, {});
    expect(prewarmTts).toHaveBeenCalledTimes(1);
    expect(prewarmVertexClient).toHaveBeenCalledTimes(1);
    expect(prewarmGenAiClient).toHaveBeenCalledTimes(1);

    // Idempotent per agent: a second invocation is a no-op.
    const second = await prewarmTurn1Pipeline(
      session,
      {},
      { prewarmDeclarations, prewarmTts, prewarmVertexClient, prewarmGenAiClient }
    );
    expect(second.ran).toBe(false);
    expect(prewarmTts).toHaveBeenCalledTimes(1);
  });

  it('isolates failures in every step and never throws', async () => {
    const broken = new PrewarmProbeLLM('broken', true);
    const healthy = new PrewarmProbeLLM('healthy');
    const session = { llm: new HedgedLLM(broken, healthy, 1000), currentAgent: {} };

    const result = await prewarmTurn1Pipeline(
      session,
      {},
      {
        prewarmDeclarations: async () => {
          throw new Error('schema boom');
        },
        prewarmTts: async () => {
          throw new Error('tts boom');
        },
        prewarmVertexClient: async () => {
          throw new Error('vertex boom');
        },
        prewarmGenAiClient: async () => {
          throw new Error('genai boom');
        },
      }
    );

    expect(result.ran).toBe(true);
    expect(result.llmWarmed).toBe(true);
    expect(broken.prewarmCalls).toBe(1);
    expect(healthy.prewarmCalls).toBe(1);
    expect(result.declarations).toBe(0);
    expect(result.ttsWarmed).toBe(false);
    expect(result.vertexWarmed).toBe(false);
    expect(result.genaiWarmed).toBe(false);
  });

  it('skips cleanly when session has neither an agent nor an LLM', async () => {
    const prewarmTts = vi.fn();
    expect((await prewarmTurn1Pipeline(null, {}, { prewarmTts })).ran).toBe(false);
    expect((await prewarmTurn1Pipeline({}, {}, { prewarmTts })).ran).toBe(false);
    expect(prewarmTts).not.toHaveBeenCalled();
  });

  it('prewarmSharedDeclarations populates the shared LRU so Turn 1 pays 0 conversions', async () => {
    const toolCtx = makeToolCtx(['turn1PrewarmAlpha', 'turn1PrewarmBeta']);
    const count = await prewarmSharedDeclarations(toolCtx, {});
    const cache = await sharedDeclarationCache();
    expect(cache).not.toBeNull();
    expect(count).toBe(2);
    if (!cache) return;

    const before = cache.conversions;
    const decls = cache.declarationsFor(toolCtx, {});
    expect(decls).toHaveLength(2);
    expect(cache.conversions).toBe(before);
  });

  it('uses a tighter initial greeting settle window than mid-call re-warms', () => {
    vi.useFakeTimers();
    try {
      const chatCtx = new llm.ChatContext();
      chatCtx.addMessage({ role: 'system', content: 'You are Ferni.' });
      const toolCtx = makeToolCtx(['quickTimer']);
      const timers: number[] = [];
      const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((
        _fn: () => void,
        ms?: number
      ) => {
        timers.push(ms ?? 0);
        return { unref: () => undefined } as unknown as ReturnType<typeof setTimeout>;
      }) as typeof setTimeout);
      try {
        const agent = {
          chatCtx,
          toolCtx,
          async updateTools(tools: Record<string, unknown>) {
            this.toolCtx = new llm.ToolContext(tools as never);
          },
        };
        armPromptCacheWarm(
          { llm: new PrewarmProbeLLM('main'), currentAgent: agent },
          { CASCADE_CACHE_WARM: 'on' }
        );
        expect(timers[0]).toBe(200);
        expect(timers[0]).toBeLessThan(WARM_SETTLE_MS);
      } finally {
        setTimeoutSpy.mockRestore();
      }
    } finally {
      vi.useRealTimers();
    }
  });
});
