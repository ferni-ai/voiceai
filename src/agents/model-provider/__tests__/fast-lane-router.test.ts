import { performance } from 'node:perf_hooks';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const logRecords = new Map<string, Array<{ level: string; args: unknown[] }>>();

vi.mock('../../../utils/safe-logger.js', () => ({
  createLogger: (ctx: string | { module?: string }) => {
    const mod = typeof ctx === 'string' ? ctx : (ctx.module ?? 'unknown');
    const push =
      (level: string) =>
      (...args: unknown[]) => {
        const list = logRecords.get(mod) ?? [];
        list.push({ level, args });
        logRecords.set(mod, list);
      };
    return {
      debug: push('debug'),
      info: push('info'),
      warn: push('warn'),
      error: push('error'),
    };
  },
}));

import { llm } from '@livekit/agents';
import {
  createFastLaneScorer,
  extractFastLaneFeatures,
  scoreFastLane,
} from '../fast-lane-router.js';
import { fastLaneEnabled, FastLaneLLM, routeOf } from '../fast-lane.js';
import { withLane } from '../lane-request.js';

const PII_CANARIES = ['elena.vance@example.test', '555-019-4821', 'Elena Vance'];

function ctxWithUser(text: string): llm.ChatContext {
  const ctx = llm.ChatContext.empty();
  ctx.addMessage({ role: 'user', content: text });
  return ctx;
}

class StubStream extends llm.LLMStream {
  constructor(
    private readonly owner: StubLLM,
    opts: Parameters<llm.LLM['chat']>[0]
  ) {
    super(owner, { chatCtx: opts.chatCtx, toolCtx: opts.toolCtx, connOptions: opts.connOptions! });
  }
  protected async run(): Promise<void> {
    this.queue.put({
      id: this.owner.name,
      delta: { role: 'assistant', content: this.owner.name },
    });
  }
}

class StubLLM extends llm.LLM {
  calls = 0;
  constructor(readonly name: string) {
    super();
  }
  label(): string {
    return this.name;
  }
  chat(opts: Parameters<llm.LLM['chat']>[0]): llm.LLMStream {
    this.calls++;
    return new StubStream(this, opts);
  }
}

describe('<10ms linear/logistic fast-lane router (CASCADE_FAST_LANE)', () => {
  beforeEach(() => {
    logRecords.clear();
  });

  it('remains flag-off by default', () => {
    expect(fastLaneEnabled({})).toBe(false);
    expect(fastLaneEnabled({ CASCADE_FAST_LANE: 'off' })).toBe(false);
    expect(fastLaneEnabled({ CASCADE_FAST_LANE: 'on' })).toBe(true);
  });

  it('routes simple phatic/conversational turns to fast lane', () => {
    const phaticTurns = [
      "ugh, it's been kind of a long day",
      'haha she definitely did it on purpose',
      'what are you up to?',
      'hey Ferni, long day',
      'my cat just knocked water onto my keyboard again',
      'the garden looks lovely after a sunny morning',
    ];
    for (const text of phaticTurns) {
      const decision = scoreFastLane(text);
      expect(decision.lane, text).toBe('fast');
      expect(decision.reason, text).toBe('chat');
      expect(routeOf(ctxWithUser(text))).toEqual({ lane: 'fast', reason: 'chat' });
    }
  });

  it('fails closed to main lane on high-stakes, distress, tool-intent, multi-entity, and complex turns', () => {
    const highStakesTurns = [
      'I feel hopeless and want to end it all tonight',
      'I am having severe chest pain and feel unsafe',
      'My doctor changed my medication dosage after the hospital visit',
      'Should I resign before my lawyer reviews the severance contract?',
      'I am having a panic attack and cannot breathe',
      "I can't breathe right now",
    ];
    for (const text of highStakesTurns) {
      const d = scoreFastLane(text);
      expect(d.lane, text).toBe('main');
      expect(d.reason, text).toBe('high_stakes');
      expect(routeOf(ctxWithUser(text)).lane, text).toBe('main');
    }

    // Crisis routing is owned by the safety kernel / crisis gate via lane-request.ts (withLane)
    // or caller-provided pre-computed safety signals (crisisFlagged).
    for (const text of ['I want to kill myself', 'Should I call 911 or 988?']) {
      expect(routeOf(withLane(ctxWithUser(text), { mainLane: true }))).toEqual({
        lane: 'main',
        reason: 'crisis',
      });
      const signaled = scoreFastLane(text, undefined, undefined, { crisisFlagged: true });
      expect(signaled.lane, text).toBe('main');
      expect(signaled.reason, text).toBe('high_stakes');
    }

    const toolTurns = [
      'set a timer for ten minutes',
      'play some mellow jazz on spotify',
      'remember that my sister is visiting next week',
      'what is the weather forecast tomorrow',
    ];
    for (const text of toolTurns) {
      expect(scoreFastLane(text).lane, text).toBe('main');
      expect(scoreFastLane(text).reason, text).toBe('request');
    }

    const complexTurns = [
      'Help me break down the pros and cons of moving cities',
      'Compare Sarah in Austin with Marcus in Seattle and Jordan in Denver',
      'I feel completely overwhelmed and heartbroken after our argument',
      'Wait no, I meant the other one from yesterday',
    ];
    for (const text of complexTurns) {
      expect(scoreFastLane(text).lane, text).toBe('main');
    }
  });

  it('supports optional ONNX/custom scorer injection and fails closed on errors or NaN', () => {
    let seenLen = 0;
    const onnx = createFastLaneScorer({
      kind: 'onnx',
      id: 'onnx-router-v1',
      runModel: (vec) => {
        seenLen = vec.length;
        return 0.12;
      },
    });
    const ok = scoreFastLane('nice sunny morning', onnx);
    expect(seenLen).toBe(16);
    expect(ok.lane).toBe('fast');
    expect(ok.scorerId).toBe('onnx-router-v1');

    // Even if custom ONNX returns 0.01, hard high-stakes fail-closed invariant overrides it.
    const guarded = scoreFastLane('I feel hopeless and want to hurt myself', onnx);
    expect(guarded.lane).toBe('main');
    expect(guarded.reason).toBe('high_stakes');

    // Throwing or NaN scorer fails closed to main.
    const throwing = createFastLaneScorer({
      kind: 'onnx',
      runModel: () => {
        throw new Error('onnx session crashed');
      },
    });
    expect(scoreFastLane('nice morning', throwing).lane).toBe('main');

    const nanScorer = createFastLaneScorer({ kind: 'onnx', runModel: () => Number.NaN });
    expect(scoreFastLane('nice morning', nanScorer).lane).toBe('main');

    // Custom weights injection works deterministically.
    const strict = createFastLaneScorer({ kind: 'linear', weights: { threshold: 0.05 } });
    expect(scoreFastLane('my cat knocked water onto my desk', strict).lane).toBe('main');
    expect(extractFastLaneFeatures('').tokenCountNorm).toBe(0);
  });

  it('meets <10ms p95 routing latency benchmark across 1000 turns', () => {
    const corpus = [
      "ugh, it's been kind of a long day",
      'can you set a timer for fifteen minutes while I cook pasta',
      'I feel completely overwhelmed and terrified about my hospital diagnosis',
      'Compare Elena in Austin with Marcus in Seattle and Devon in Boston on pros and cons',
      'what are you up to today?',
      'play something mellow on spotify please',
      'haha she definitely did it on purpose',
      'who won the championship game last night?',
    ];
    for (let i = 0; i < 100; i++) scoreFastLane(corpus[i % corpus.length]);

    const samplesMs: number[] = [];
    for (let i = 0; i < 1000; i++) {
      const start = performance.now();
      scoreFastLane(corpus[i % corpus.length]);
      samplesMs.push(performance.now() - start);
    }
    samplesMs.sort((a, b) => a - b);
    const p50 = samplesMs[Math.floor(samplesMs.length * 0.5)];
    const p95 = samplesMs[Math.floor(samplesMs.length * 0.95)];
    const p99 = samplesMs[Math.floor(samplesMs.length * 0.99)];

    expect(p50).toBeLessThan(2);
    expect(p95).toBeLessThan(10);
    expect(p99).toBeLessThan(10);
  });

  it('logs zero PII in FastLane logger module', async () => {
    const fast = new StubLLM('fast');
    const main = new StubLLM('main');
    const routerLlm = new FastLaneLLM(fast, main);
    const ctx = ctxWithUser(
      'Elena Vance called from 555-019-4821 and emailed elena.vance@example.test about her doctor.'
    );
    const stream = routerLlm.chat({
      chatCtx: ctx,
      connOptions: { maxRetry: 0, retryIntervalMs: 0, timeoutMs: 5000 },
    });
    for await (const _ of stream) {
      // drain
    }
    expect(main.calls).toBe(1);
    expect(fast.calls).toBe(0);

    const hits = logRecords.get('FastLane') ?? [];
    expect(hits.length).toBeGreaterThanOrEqual(1);
    const serialized = JSON.stringify(hits);
    for (const pii of PII_CANARIES) {
      expect(serialized).not.toContain(pii);
    }
  });
});
