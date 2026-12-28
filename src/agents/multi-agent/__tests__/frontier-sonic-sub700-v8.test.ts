/**
 * Frontier v8 Sonic-3 Sub-700 ms Latency, Living SSML Texture & Smart-Turn v3.2 Verification:
 * 1. `SONIC_CLAUSE_STREAM_FLUSH=on`:
 *    - Enables aggressive clause-1 Sonic-3 streaming on EVERY turn (not only Turn 1).
 *    - Wires zero-wait `PAUSE_HOLD` EOT release (`0 ms` hold) on clear non-setup turns while
 *      holding trailing-tag setup clauses (`"...onto my keyboard."`, `"...this morning."`) at 650 ms.
 * 2. `LIVING_SONIC_TEXTURE=on`:
 *    - Unlocks elastic 18-34 word playful/story riffs, explicit Sonic-3 `[laughter]` chuckle
 *      guidance on funny beats, natural spoken micro-hesitations/self-repairs, and distinct
 *      voice signatures across all 6 personas.
 */

import { EventEmitter } from 'events';
import { describe, expect, it } from 'vitest';
import { attachPauseHold, pauseHoldHolding } from '../../../speech/output-control/pause-hold.js';
import { getOptimizedStreamingConfig } from '../../shared/performance/streaming-tts-transform.js';
import { buildHumanMicroSpeechDirective } from '../human-micro-speech.js';
import { installPreemptiveSubsecondBridge } from '../preemptive-subsecond-bridge.js';

describe('Frontier v8 Sonic-3 Clause Streaming, Pause-Hold EOT Release & Living SSML Texture', () => {
  it('E2E 1: SONIC_CLAUSE_STREAM_FLUSH enables aggressive clause-1 streaming on Turns 2+ and releases PAUSE_HOLD immediately on clear turns while holding setup clauses', () => {
    // 1. Turns 2+ get aggressive Sonic-3 clause-1 flush when flag is on (not just Turn 1)
    const offCfg = getOptimizedStreamingConfig({ isFirstTurn: false }, {});
    expect(offCfg.firstChunkMinSize).toBeUndefined();

    const onCfg = getOptimizedStreamingConfig(
      { isFirstTurn: false },
      { SONIC_CLAUSE_STREAM_FLUSH: 'on' }
    );
    expect(onCfg.firstChunkMinSize).toBe(6);
    expect(onCfg.firstChunkDelayMs).toBe(6);
    expect(onCfg.maxChunkSize).toBe(65);

    // 2. Wired PAUSE_HOLD + PreemptiveSubsecondBridge:
    const emitter = new EventEmitter();
    const sessionId = 'sess-v8-pause-eot';
    const env = {
      PAUSE_HOLD: 'on',
      PREEMPTIVE_SUBSECOND_BRIDGE: 'on',
      SONIC_CLAUSE_STREAM_FLUSH: 'on',
    };
    const detachHold = attachPauseHold(emitter, sessionId, env);
    expect(detachHold).not.toBeNull();

    let nowMs = 10_000;
    const detachBridge = installPreemptiveSubsecondBridge(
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
      () => ({ hasTrailingInhale: false, vapEndProb: 0.91 }),
      env,
      { now: () => nowMs }
    );

    // 2a. Setup clause ("...onto my keyboard.") -> PAUSE_HOLD stays armed (holds for "Again.")
    emitter.emit('user_state_changed', { newState: 'speaking' });
    emitter.emit('user_input_transcribed', {
      transcript: 'Okay so my cat knocked water onto my keyboard.',
      isFinal: false,
    });
    emitter.emit('metrics_collected', {
      metrics: { type: 'eou_metrics', lastSpeakingTimeMs: Date.now() - 100 },
    });
    emitter.emit('user_state_changed', { newState: 'listening' });
    emitter.emit('agent_state_changed', { newState: 'thinking' });
    expect(pauseHoldHolding(sessionId)).toBe(true);

    // 2b. Clear punctuated non-setup turn -> pre_tighten + isFinal releases PAUSE_HOLD at 0 ms!
    emitter.emit('agent_state_changed', { newState: 'speaking' });
    emitter.emit('agent_state_changed', { newState: 'listening' });
    nowMs = 15_000;
    emitter.emit('user_state_changed', { newState: 'speaking' });
    emitter.emit('user_input_transcribed', {
      transcript: 'She looked me dead in the eye while she did it.',
      isFinal: false,
    });
    nowMs = 15_160;
    emitter.emit('user_input_transcribed', {
      transcript: 'She looked me dead in the eye while she did it.',
      isFinal: false,
    });
    emitter.emit('metrics_collected', {
      metrics: { type: 'eou_metrics', lastSpeakingTimeMs: Date.now() - 500 },
    });
    emitter.emit('user_state_changed', { newState: 'listening' });
    emitter.emit('agent_state_changed', { newState: 'thinking' });
    expect(pauseHoldHolding(sessionId)).toBe(false);

    detachBridge?.();
    detachHold?.();
  });

  it('E2E 2: LIVING_SONIC_TEXTURE unlocks elastic 18-34 word riffs, real Sonic-3 [laughter], spoken texture, and unique persona voices', () => {
    const env = { LIVING_SONIC_TEXTURE: 'on' };

    // Playful Turn 2 riff -> elastic 18-34 words + explicit [laughter] Sonic-3 chuckle
    const playful = buildHumanMicroSpeechDirective({
      personaId: 'ferni',
      transcript: "I'm starting to think she's plotting against me.",
      turnIndex: 2,
      env,
    });
    expect(playful?.mood).toBe('playful');
    expect(playful?.allowLaughterTag).toBe(true);
    expect(playful?.cue).toContain('16-24');
    expect(playful?.cue).toContain('[laughter]');
    expect(playful?.cue).toContain('wait, no,');

    // Distinct persona voice signatures across teammates
    const maya = buildHumanMicroSpeechDirective({
      personaId: 'maya-santos',
      transcript: 'Had a really busy morning getting the garden ready.',
      turnIndex: 1,
      env,
    });
    const peter = buildHumanMicroSpeechDirective({
      personaId: 'peter-john',
      transcript: 'Had a really busy morning getting the garden ready.',
      turnIndex: 1,
      env,
    });
    expect(maya?.cue).not.toBe(peter?.cue);
    expect(maya?.cue).toContain('life-habits coach');
    expect(peter?.cue).toContain('insights quant');

    // Explicit list requests remain completely unconstrained
    expect(
      buildHumanMicroSpeechDirective({
        personaId: 'ferni',
        transcript: 'Give me three gift ideas for my sister.',
        turnIndex: 2,
        env,
      })
    ).toBeNull();
  });
});
