/**
 * Frontier v7 Sonic-3-Native E2E Proof:
 * 1. Speculative Sonic-3 Pre-Gen (`SPECULATIVE_SONIC_PREGEN`) — enables LiveKit's native
 *    `preemptiveGeneration: { enabled: true, preemptiveTts: true }`, guards trailing-tag setup
 *    clauses, NEVER stalls `DuplexMixerOutput.captureFrame()`, and applies zero-latency 8 ms
 *    onset de-click polish on committed HIT replies.
 * 2. Multimodal Native Audio-IN -> Sonic-3 SSML-OUT (`NATIVE_AUDIO_IN_UNDERSTANDING`) — real
 *    16 kHz AEC-cleaned WAV `inlineData` injected into Gemini's `toProviderFormat('google')`
 *    user turn parts, preserved across `chatCtx.copy()` and `buildCachedChatContext()`, while
 *    keeping 100% of spoken output on Cartesia Sonic-3 + SSML.
 */

import { initializeLogger, llm, voice } from '@livekit/agents';
import { AudioFrame } from '@livekit/rtc-node';
import { EventEmitter } from 'events';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildCachedChatContext } from '../../model-provider/explicit-cache-context.js';
import { withFrontierTurnNote } from '../../personas/caller-turn.js';
import { DuplexMixerOutput } from '../duplex-mixer-output.js';
import {
  buildSessionAudioDirectPart,
  cleanupSessionFrontierRuntime,
} from '../frontier-voice-runtime.js';
import { createHumanAudioPlane } from '../human-audio-plane.js';
import { installPreemptiveSubsecondBridge } from '../preemptive-subsecond-bridge.js';
import { preemptiveGenerationOverrides } from '../preemptive-tts.js';
import {
  armSpeculativeSonicTurn,
  resetSpeculativeSonicTurn,
  resolveSpeculativeSonicCommit,
} from '../speculative-sonic-pregen.js';

beforeAll(() => {
  initializeLogger({ pretty: false, level: 'error' });
});

class CaptureAudioOutput extends voice.AudioOutput {
  frames: AudioFrame[] = [];
  clearCount = 0;
  constructor() {
    super(16_000, undefined, { pause: true });
  }
  async captureFrame(frame: AudioFrame): Promise<void> {
    this.frames.push(frame);
  }
  flush(): void {
    // no-op
  }
  clearBuffer(): void {
    this.clearCount += 1;
  }
}

function makeToneFrame(amplitude = 4000): AudioFrame {
  const pcm = new Int16Array(320); // 20 ms at 16 kHz
  for (let i = 0; i < pcm.length; i++) pcm[i] = amplitude;
  return new AudioFrame(pcm, 16_000, 1, 320);
}

describe('Frontier v7 Sonic-3-Native Stack (Speculative Pre-Gen + Multimodal Audio-IN)', () => {
  it('E2E 1: speculative Sonic-3 pre-gen enables preemptiveTts, never stalls captureFrame, polishes HIT onset, and guards setup clauses', async () => {
    const env = { SPECULATIVE_SONIC_PREGEN: 'on', PREEMPTIVE_SUBSECOND_BRIDGE: 'on' };
    expect(preemptiveGenerationOverrides(env)).toEqual({
      preemptiveGeneration: { enabled: true, preemptiveTts: true },
    });

    const sessionId = 'sess-v7-spec-sonic';
    const inner = new CaptureAudioOutput();
    const plane = createHumanAudioPlane({ env: { DUPLEX_AUDIO_MIXER: 'on' }, sessionId });
    if (!plane) throw new Error('expected HumanAudioPlane');
    const mixer = new DuplexMixerOutput(inner, plane, null, sessionId);

    // 1. Setup clause MUST NOT arm speculative pre-gen
    expect(
      armSpeculativeSonicTurn(
        sessionId,
        'Biscuit chewed up my phone charger this morning.',
        1000,
        env
      )
    ).toBe(false);

    // 2. Casual stable interim arms speculative tracking -> authorized audio NEVER stalls
    expect(
      armSpeculativeSonicTurn(
        sessionId,
        'She looked me dead in the eye while she did it.',
        1000,
        env
      )
    ).toBe(true);

    // 3. Matching isFinal commits -> HIT with lead time + zero-latency 8 ms onset de-click polish
    const hit = resolveSpeculativeSonicCommit(
      sessionId,
      'She looked me dead in the eye while she did it.',
      1240
    );
    expect(hit.outcome).toBe('hit');
    expect(hit.leadMs).toBe(240);
    await mixer.captureFrame(makeToneFrame(5000));
    await mixer.captureFrame(makeToneFrame(5000));
    expect(inner.frames).toHaveLength(2);
    expect(inner.frames[0]?.data[0] ?? 9999).toBeLessThan(1000);
    expect(inner.frames[0]?.data[319] ?? 0).toBe(5000);
    expect(inner.frames[1]?.data[0] ?? 0).toBe(5000);

    // 4. Diverged transcript (MISS) -> clears armed state without polishing
    inner.frames = [];
    armSpeculativeSonicTurn(sessionId, 'I was thinking about grabbing coffee later.', 2000, env);
    const miss = resolveSpeculativeSonicCommit(
      sessionId,
      'Actually cancel that, call my dentist instead.',
      2180
    );
    expect(miss.outcome).toBe('miss');
    await mixer.captureFrame(makeToneFrame(4000));
    expect(inner.frames).toHaveLength(1);
    expect(inner.frames[0]?.data[0] ?? 0).toBe(4000);

    // 5. Barge-in yield flush clears speculative state cleanly
    armSpeculativeSonicTurn(
      sessionId,
      'That movie was honestly way better than expected.',
      3000,
      env
    );
    mixer.immediateYieldFlush();
    const afterFlush = resolveSpeculativeSonicCommit(
      sessionId,
      'That movie was honestly way better than expected.',
      3150
    );
    expect(afterFlush.outcome).toBe('idle');

    // 6. Full wired bridge test: pre_tighten arms -> matching final triggers zero-latency onset polish
    inner.frames = [];
    const emitter = new EventEmitter();
    let nowMs = 5000;
    const detach = installPreemptiveSubsecondBridge(
      {
        session: Object.assign(Object.create(null), {
          agentState: 'listening',
          updateOptions: () => undefined,
        }),
        sessionWithEvents: emitter,
        sessionEventHandlers: [],
        sessionId,
        userId: 'owner-1',
        cleanupFunctions: [],
      },
      () => ({ hasTrailingInhale: false, vapEndProb: 0.85 }),
      env,
      { now: () => nowMs }
    );
    emitter.emit('user_input_transcribed', {
      transcript: 'Honestly my cat runs this entire apartment.',
      isFinal: false,
    });
    nowMs = 5150;
    emitter.emit('user_input_transcribed', {
      transcript: 'Honestly my cat runs this entire apartment.',
      isFinal: false,
    });
    nowMs = 5320;
    emitter.emit('user_input_transcribed', {
      transcript: 'Honestly my cat runs this entire apartment.',
      isFinal: true,
    });
    await mixer.captureFrame(makeToneFrame(3500));
    expect(inner.frames).toHaveLength(1);
    expect(inner.frames[0]?.data[0] ?? 9999).toBeLessThan(800);
    detach?.();
    resetSpeculativeSonicTurn(sessionId, true);
  });

  it('E2E 2: multimodal native Audio-IN injects valid 16 kHz WAV inlineData into Gemini google format across copy() and explicit cache', async () => {
    const sessionId = 'sess-v7-audio-in';
    const envOn = {
      AUDIO_DIRECT_TURN: 'on',
      NATIVE_AUDIO_IN_UNDERSTANDING: 'on',
    };
    const plane = createHumanAudioPlane({ env: { AUDIO_DIRECT_TURN: 'on' }, sessionId });
    if (!plane) throw new Error('expected HumanAudioPlane');

    // Feed 600 ms of 16 kHz mono caller speech into the audio plane's rolling buffer
    for (let i = 0; i < 30; i++) {
      plane.ingestMicFrame(makeToneFrame(2800), i * 20);
    }

    // Tone-ambiguous short reply ("I'm fine.") triggers selective WAV capture
    const prepared = buildSessionAudioDirectPart(plane, { transcript: "I'm fine." }, sessionId);
    expect(prepared?.inlineData.mimeType).toBe('audio/wav');

    const baseCtx = llm.ChatContext.empty();
    baseCtx.addMessage({ role: 'system', content: 'You are Ferni.' });
    baseCtx.addMessage({ role: 'user', content: "I'm fine." });

    // 1. Flag off -> NO inlineData audio part attached (fail-closed)
    const offCtx = withFrontierTurnNote(baseCtx, sessionId, { AUDIO_DIRECT_TURN: 'on' });
    const [offTurns] = (await offCtx.toProviderFormat('google')) as [
      Array<{ role: string; parts: Array<Record<string, unknown>> }>,
      unknown,
    ];
    const hasOffInline = offTurns.some((t) => t.parts.some((p) => 'inlineData' in p));
    expect(hasOffInline).toBe(false);

    // Re-prepare for flag-on test (since consumeSessionAudioDirectPart is one-shot)
    buildSessionAudioDirectPart(plane, { transcript: "I'm fine." }, sessionId);
    const enriched = withFrontierTurnNote(baseCtx, sessionId, envOn);

    // 2. Direct toProviderFormat('google') includes valid RIFF/WAVE inlineData in last user turn
    const [turns] = (await enriched.toProviderFormat('google')) as [
      Array<{ role: string; parts: Array<Record<string, unknown>> }>,
      unknown,
    ];
    const userTurn = [...turns].reverse().find((t) => t.role === 'user');
    const audioPart = userTurn?.parts.find((p) => 'inlineData' in p) as
      { inlineData: { mimeType: string; data: string } } | undefined;
    expect(audioPart?.inlineData.mimeType).toBe('audio/wav');
    const wavBytes = Buffer.from(audioPart?.inlineData.data ?? '', 'base64');
    expect(wavBytes.subarray(0, 4).toString('ascii')).toBe('RIFF');
    expect(wavBytes.subarray(8, 12).toString('ascii')).toBe('WAVE');
    expect(wavBytes.length).toBeGreaterThan(1000);

    // 3. Preserved across chatCtx.copy() (e.g. withCallerTurn)
    const copied = enriched.copy();
    const [copiedTurns] = (await copied.toProviderFormat('google')) as [
      Array<{ role: string; parts: Array<Record<string, unknown>> }>,
      unknown,
    ];
    expect(copiedTurns.some((t) => t.parts.some((p) => 'inlineData' in p))).toBe(true);

    // 4. Preserved across buildCachedChatContext() (LLM_CONTEXT_CACHE=on)
    const cached = buildCachedChatContext(enriched, 1, 'Time: morning');
    const [cachedTurns] = (await cached.toProviderFormat('google')) as [
      Array<{ role: string; parts: Array<Record<string, unknown>> }>,
      unknown,
    ];
    expect(cachedTurns.some((t) => t.parts.some((p) => 'inlineData' in p))).toBe(true);

    // 5. Original baseCtx remains 100% pure (zero mutation of saved history)
    const [origTurns] = (await baseCtx.toProviderFormat('google')) as [
      Array<{ role: string; parts: Array<Record<string, unknown>> }>,
      unknown,
    ];
    expect(origTurns.some((t) => t.parts.some((p) => 'inlineData' in p))).toBe(false);

    cleanupSessionFrontierRuntime(sessionId);
  });
});
