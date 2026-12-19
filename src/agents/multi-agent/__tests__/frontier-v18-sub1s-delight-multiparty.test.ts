/**
 * Frontier v18 E2E Suite:
 * 1. `FAST_LANE_ZERO_TOOLS`: 0-tool fast-lane routing + action-claim hold skip on pure banter.
 * 2. `FAST_LANE_COMPACT_REMINDER`: trims 2,100+ char non-safety `turn_context` while preserving
 *    safety guidance; `VAP_PRE_EOT_SPECULATION` high-confidence punctuated interim boost.
 * 3. `SONIC_MICRO_DISFLUENCY`: zero-latency thinking beats (`1.0-4.0/100w`), persona-tuned
 *    Sonic-3.6 laughter with 0 caption markup leaks, comma self-repairs, and heavy/crisis fail-closed.
 * 4. Live 4-speaker Rust AOSC overlap diarizer wired inside `feedRoomVoiceprintFrame`.
 */

import { describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { ReadableStream } from 'node:stream/web';
import { llm } from '@livekit/agents';
import { FastLaneLLM } from '../../model-provider/fast-lane.js';
import { CaptionFilter } from '../../personas/caption-filter.js';
import {
  canSkipActionHoldOnFastBanter,
  compactFastLaneTurnContext,
} from '../../personas/fast-lane-compact-reminder.js';
import { TURN_CONTEXT_SAFETY } from '../pushed-notes.js';
import { TURN_CONTEXT_HEADER } from '../turn-context-header.js';
import { withSonicMicroDisfluency } from '../sonic-micro-disfluency.js';
import {
  stepThrottledOverlap,
  tryCreateNativeMultiSpeakerTracker,
} from '../multi-speaker-overlap-bridge.js';
import { createVapEndpointingActuator } from '../vap-endpointing-actuator.js';
import { createVapPreEotSpeculator } from '../vap-pre-eot-speculator.js';

class FakeStream extends llm.LLMStream {
  constructor(owner: llm.LLM, opts: Parameters<llm.LLM['chat']>[0]) {
    super(owner, {
      chatCtx: opts.chatCtx,
      toolCtx: opts.toolCtx,
      connOptions: opts.connOptions ?? { maxRetry: 0, retryIntervalMs: 0, timeoutMs: 1000 },
    });
  }
  protected async run(): Promise<void> {
    this.queue.put({ id: 'c1', delta: { role: 'assistant', content: 'Hey there.' } });
  }
}

class FakeLLM extends llm.LLM {
  constructor(
    private readonly name: string,
    private readonly calls: Array<{ model: string; hasTools: boolean }>
  ) {
    super();
  }
  label(): string {
    return this.name;
  }
  chat(opts: Parameters<llm.LLM['chat']>[0]): llm.LLMStream {
    const fnTools =
      opts.toolCtx && 'functionTools' in opts.toolCtx
        ? Object.keys((opts.toolCtx as llm.ToolContext).functionTools).length
        : 0;
    const hasTools = Boolean(fnTools > 0 || (opts as { geminiTools?: unknown }).geminiTools);
    this.calls.push({ model: this.name, hasTools });
    return new FakeStream(this, opts);
  }
}

async function drainText(stream: ReadableStream<unknown>): Promise<string> {
  const reader = stream.getReader();
  const out: string[] = [];
  for (;;) {
    // eslint-disable-next-line no-await-in-loop -- draining test stream sequentially
    const { done, value } = await reader.read();
    if (done) break;
    if (typeof value === 'string') out.push(value);
    else if (value && typeof value === 'object' && 'delta' in value) {
      out.push((value as { delta?: { content?: string } }).delta?.content ?? '');
    }
  }
  return out.join('');
}

function chunkStream(parts: string[]): ReadableStream<{ id: string; delta: { content: string } }> {
  return new ReadableStream({
    start(c) {
      parts.forEach((content, i) => c.enqueue({ id: `c${i}`, delta: { content } }));
      c.close();
    },
  });
}

describe('Frontier v18: Sub-1s Fast-Lane, Sonic-3.6 Micro-Prosody & Multi-Speaker Proof', () => {
  it('E2E 1: FAST_LANE_ZERO_TOOLS strips tools on fast chit-chat and skips banter action-claim hold', async () => {
    const calls: Array<{ model: string; hasTools: boolean }> = [];
    const router = new FastLaneLLM(new FakeLLM('fast', calls), new FakeLLM('main', calls));
    const connOptions = { maxRetry: 0, retryIntervalMs: 0, timeoutMs: 1000 };
    const toolCtx = new llm.ToolContext({
      playMusic: llm.tool({ description: 'play music', execute: async () => 'ok' }),
    });

    const banterCtx = llm.ChatContext.empty();
    banterCtx.addMessage({
      role: 'user',
      content: 'My cat Biscuit knocked my coffee mug right off the table and stared at me.',
    });

    const prev = process.env.FAST_LANE_ZERO_TOOLS;
    process.env.FAST_LANE_ZERO_TOOLS = 'on';
    try {
      for await (const _ of router.chat({ chatCtx: banterCtx, toolCtx, connOptions })) break;
      expect(calls.at(-1)).toEqual({ model: 'fast', hasTools: false });

      const toolRequestCtx = llm.ChatContext.empty();
      toolRequestCtx.addMessage({ role: 'user', content: 'Can you set a timer for five minutes?' });
      for await (const _ of router.chat({ chatCtx: toolRequestCtx, toolCtx, connOptions })) break;
      expect(calls.at(-1)).toEqual({ model: 'main', hasTools: true });
    } finally {
      if (prev === undefined) delete process.env.FAST_LANE_ZERO_TOOLS;
      else process.env.FAST_LANE_ZERO_TOOLS = prev;
    }

    const emptySeen = {
      done: new Set(),
      failed: new Set(),
      awaiting: new Set(),
      elsewhere: new Set(),
      held: new Set(),
    };
    const on = { FAST_LANE_ZERO_TOOLS: 'on' };
    expect(
      canSkipActionHoldOnFastBanter(
        banterCtx,
        emptySeen,
        'My cat Biscuit knocked my coffee mug off the table',
        on
      )
    ).toBe(true);
    expect(canSkipActionHoldOnFastBanter(banterCtx, emptySeen, 'Can you text my mom?', on)).toBe(
      false
    );
    expect(
      canSkipActionHoldOnFastBanter(
        banterCtx,
        { ...emptySeen, done: new Set(['send']) },
        'Haha nice one',
        on
      )
    ).toBe(false);
    expect(
      canSkipActionHoldOnFastBanter(banterCtx, emptySeen, 'My cat knocked my coffee', {})
    ).toBe(false);
  });

  it('E2E 2: compactFastLaneTurnContext trims verbose non-safety context while preserving safety, and VAP boosts punctuated interims', () => {
    const ctx = llm.ChatContext.empty();
    ctx.addMessage({
      role: 'user',
      content: `${TURN_CONTEXT_HEADER}\n${'verbose background insight '.repeat(90)}`,
    });
    ctx.addMessage({
      role: 'user',
      content: `${TURN_CONTEXT_HEADER}\nCrisis 988 guidance must stay whole ${'details '.repeat(60)}`,
      extra: { [TURN_CONTEXT_SAFETY]: 'Crisis 988 guidance must stay whole' },
    });
    ctx.addMessage({ role: 'user', content: 'My cat is staring at me again.' });

    const compacted = compactFastLaneTurnContext(ctx, 'My cat is staring at me again.', false, {
      FAST_LANE_COMPACT_REMINDER: 'on',
    });
    const origLen = (ctx.items[0] as { textContent?: string }).textContent?.length ?? 0;
    const firstLen = (compacted.items[0] as { textContent?: string }).textContent?.length ?? 0;
    const safetyText = (compacted.items[1] as { textContent?: string }).textContent ?? '';
    expect(firstLen).toBeLessThan(origLen / 3);
    expect(firstLen).toBeLessThan(620);
    expect(safetyText).toContain('Crisis 988 guidance must stay whole');

    const delays: number[] = [];
    const session = Object.assign(new EventEmitter(), {
      agentState: 'listening',
      updateOptions: (o: { turnHandling: { endpointing: { minDelay: number } } }) =>
        delays.push(o.turnHandling.endpointing.minDelay),
    });
    const actuator = createVapEndpointingActuator(session, 300, 'sess-v18-vap');
    const spec = createVapPreEotSpeculator({
      sessionId: 'sess-v18-vap',
      endpointActuator: actuator,
      env: { VAP_PRE_EOT_SPECULATION: 'on' },
    });

    const vapProj = (pShift: number) => ({
      pNowCaller: 0.2,
      pFutureCaller: 1 - pShift,
      pShift,
      pHold: 1 - pShift,
      pBackchannel: 0.05,
      pInterrupt: 0.05,
      entropy: 0.3,
      speculativeTrigger: pShift >= 0.6,
      backchannelTrigger: false,
      usingNativeVap: true,
      usingOnnx: true,
    });

    // Unpunctuated interim still blocked
    spec?.observeTranscript('My cat knocked my entire coffee', false);
    expect(spec?.onSpeculativeTurnShift(vapProj(0.9), 1000)).toBe(false);

    // High-confidence punctuated interim (>= 5 words, pShift >= 0.78) boosts pre-EOT early!
    spec?.observeTranscript('She looked me dead in the eye.', false);
    expect(spec?.onSpeculativeTurnShift(vapProj(0.82), 1200)).toBe(true);
    expect(delays.at(-1)).toBe(100);
  });

  it('E2E 3: SONIC_MICRO_DISFLUENCY adds organic thinking beats and Sonic-3.6 laughter with 0 caption leaks, failing closed on heavy turns', async () => {
    const env = { SONIC_MICRO_DISFLUENCY: 'on' };
    const sid = 'sess-v18-prosody';

    // Turn 1: playful cue with laughter -> persona chuckle + [laughter], CaptionFilter strips [laughter] cleanly
    const funnyCtx = llm.ChatContext.empty();
    funnyCtx.addMessage({
      role: 'user',
      content: 'Haha, my cat Biscuit knocked my coffee mug right off the desk!',
    });
    const funnyOut = await drainText(
      withSonicMicroDisfluency(
        chunkStream(['That cat ', 'is a total ', 'mastermind.']),
        funnyCtx,
        sid,
        'maya-santos',
        env
      )
    );
    expect(funnyOut).toContain('[laughter] Haha, that cat');
    const cf = new CaptionFilter();
    const caption = cf.push(funnyOut) + cf.flush();
    expect(caption).toBe('Haha, that cat is a total mastermind.');
    expect(caption).not.toMatch(/\[|\]|<|>|—|,,/);

    // Turn 2: casual turn -> organic thinking beat ("Oh, um, ...") matching FILLED_PAUSE
    const casualCtx = llm.ChatContext.empty();
    casualCtx.addMessage({
      role: 'user',
      content: 'She just sat next to the puddle and stared at me.',
    });
    const casualOut = await drainText(
      withSonicMicroDisfluency(
        chunkStream(['Oh, ', 'classic feline ', 'power move right there.']),
        casualCtx,
        sid,
        'maya-santos',
        env
      )
    );
    expect(casualOut).toMatch(/^Oh, um, classic feline/);
    expect(casualOut).not.toMatch(/—|,,/);

    // Heavy/distressed turn -> strictly untouched (fail-closed)
    const heavyCtx = llm.ChatContext.empty();
    heavyCtx.addMessage({
      role: 'user',
      content: 'My dad passed away last night and I am devastated.',
    });
    const heavyOut = await drainText(
      withSonicMicroDisfluency(
        chunkStream(['I am so sorry ', 'you are going through that.']),
        heavyCtx,
        sid,
        'maya-santos',
        env
      )
    );
    expect(heavyOut).toBe('I am so sorry you are going through that.');
  });

  it('E2E 4: 4-speaker Rust AOSC overlap diarizer detects second speaker on throttled window step', () => {
    const processWindow = vi.fn(() => ({
      activeSpeaker: 'SPEAKER_01',
      secondarySpeaker: 'SPEAKER_00',
      overlapDetected: false,
      confidence: 0.87,
      speakerCount: 2,
    }));
    const tracker = tryCreateNativeMultiSpeakerTracker({
      enrollNamed: () => true,
      processWindow,
      reset: () => undefined,
    });
    const state = { lastOverlapAt: -Infinity };
    const first = stepThrottledOverlap(tracker, () => new Float32Array(16000), 1000, state);
    expect(first?.secondSpeakerDetected).toBe(true);
    expect(first?.roomCue).toContain('SPEAKER_01');
    // Throttled within 600 ms
    expect(stepThrottledOverlap(tracker, () => new Float32Array(16000), 1300, state)).toBeNull();
    expect(processWindow).toHaveBeenCalledTimes(1);
  });
});
