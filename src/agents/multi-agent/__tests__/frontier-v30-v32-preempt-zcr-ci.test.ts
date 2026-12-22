/**
 * Frontier v30–v32 E2E Unit Tests:
 * - v30: Preflight `setSessionRhythmCue` parity keeps `chatCtx` byte-identical across interim
 *        preflight and `isFinal` commit so LiveKit reuses preemptive Sonic-3.6 audio.
 * - v31: Assertive high-ZCR floor-take fastpath (`220 ms` at `rms >= -18 dBFS`, true 16 kHz
 *        `zcr >= 0.10`) on non-speakerphone routes while surviving 100% of soft low-ZCR
 *        backchannels (`Mm-hmm`), plus automatic zero-RTT RAM micro-backchannel fallback on
 *        breath-valley fire.
 * - v32: Turn 3 explicit elastic brevity override (`32-46` words) and Rust media-plane formal
 *        proof CI workflow wiring.
 */

import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createFastYieldAcousticTracker } from '../duplex-fast-yield.js';
import { applyLivingOutputOverlaysInPlace, clearLivingDspState } from '../duplex-living-dsp.js';
import { attachFrontierV5FrameHub, feedFrontierV5Frame } from '../frontier-v5-frame-hub.js';
import { cleanupSessionFrontierRuntime, getSessionRhythmCue } from '../frontier-voice-runtime.js';
import { buildHumanMicroSpeechDirective } from '../human-micro-speech.js';
import { installSpeculativeTurnActuator } from '../speculative-turn-actuator.js';

describe('Frontier v30–v32 — Preemptive Reuse, ZCR Floor-Take & Rust CI Gate', () => {
  it('v30: pre-shapes rhythm cue on punctuated interim and keeps it byte-identical on isFinal for preemptive reuse', () => {
    const sid = 'sess-v30-preempt-parity';
    const env = {
      SPECULATIVE_PREWARM_ACTUATOR: 'on',
      LIVING_SONIC_TEXTURE: 'on',
      HUMAN_MICRO_SPEECH_PROSODY: 'on',
    };
    const emitter = new EventEmitter();
    const updateOptions = vi.fn();
    installSpeculativeTurnActuator(
      {
        session: {
          agentState: 'listening',
          userData: { personaId: 'ferni' },
          updateOptions,
        } as unknown as Parameters<typeof installSpeculativeTurnActuator>[0]['session'],
        sessionWithEvents: emitter as unknown as Parameters<
          typeof installSpeculativeTurnActuator
        >[0]['sessionWithEvents'],
        sessionEventHandlers: [],
        sessionId: sid,
        userId: 'uid-v30',
        cleanupFunctions: [],
      },
      env
    );

    // 1. Punctuated interim arrives BEFORE isFinal -> sets Turn 1 rhythm cue during preflight
    emitter.emit('user_input_transcribed', {
      transcript: 'Had a really long day at work.',
      isFinal: false,
    });
    const preflightCue = getSessionRhythmCue(sid);
    expect(preflightCue).toContain('7-11');

    // 2. Final commit arrives with slightly refined text -> preserves EXACT same cue string!
    emitter.emit('user_input_transcribed', {
      transcript: 'Had a really long day at work today.',
      isFinal: true,
    });
    expect(getSessionRhythmCue(sid)).toBe(preflightCue);

    // 3. Explicit detail request still clears rhythm cue cleanly
    emitter.emit('user_input_transcribed', {
      transcript: 'Give me three gift ideas for my sister.',
      isFinal: true,
    });
    expect(getSessionRhythmCue(sid)).toBeNull();
    cleanupSessionFrontierRuntime(sid);
  });

  it('v31: assertive high-ZCR floor-take cuts at 220 ms while soft low-ZCR backchannel survives, and breath valley queues RAM backchannel', () => {
    const tracker = createFastYieldAcousticTracker();
    const tuning = { bargeInMinSpeechMs: 420, route: 'web' };

    // Soft nasal "Mm-hmm" (rms -21 dBFS, true 16 kHz low ZCR 0.06, 460 ms) -> NEVER cuts!
    for (let t = 20; t <= 460; t += 20) {
      const v = tracker.observeSpeech(20, tuning, { rmsDb: -21, zcr: 0.06 });
      expect(v.shouldYield).toBe(false);
    }

    tracker.reset();
    // Assertive "Wait, sorry!" (rms -15 dBFS, true 16 kHz ZCR 0.12 >= 0.10 assertive threshold,
    // below 0.14 consonant threshold) -> yields at 220 ms via assertive_floor_take!
    let yieldedAt: number | null = null;
    let reason: string | null = null;
    for (let t = 20; t <= 400; t += 20) {
      const v = tracker.observeSpeech(20, tuning, { rmsDb: -15, zcr: 0.12 });
      if (v.shouldYield && yieldedAt === null) {
        yieldedAt = t;
        ({ reason } = v);
      }
    }
    expect(yieldedAt).toBe(220);
    expect(reason).toBe('assertive_floor_take');

    // Speakerphone route stays protected from assertive and consonant fast-cuts
    tracker.reset();
    for (let t = 20; t <= 300; t += 20) {
      const v = tracker.observeSpeech(
        20,
        { bargeInMinSpeechMs: 560, route: 'speakerphone' },
        { rmsDb: -14, zcr: 0.18 }
      );
      expect(v.shouldYield).toBe(false);
    }

    // Breath-valley fire with no external clip player automatically queues RAM micro-backchannel
    const sessionObj = {};
    const sid = 'sess-v31-bc-ram';
    const detach = attachFrontierV5FrameHub({
      session: sessionObj,
      sessionId: sid,
      personaId: 'ferni',
      env: { RUST_BREATH_VALLEY_BACKCHANNEL: 'on' },
    });
    const baseReport = {
      voicedMs: 1600,
      silenceMs: 180,
      energyTrendDbPerS: -2.5,
      hasTrailingInhale: false,
      isDoubleTalk: false,
      rmsDb: -22,
      pitchHz: 180,
      f0SlopeHzPerS: -10,
      syllableRate: 3.8,
      speechRateWpm: 145,
      entrainment: { gainTrimDb: 0, rateRatio: 1 },
      cleanedPcm: new Int16Array(320),
    };
    feedFrontierV5Frame(sessionObj, baseReport as never, 0.35, false, 10_000);
    feedFrontierV5Frame(
      sessionObj,
      { ...baseReport, silenceMs: 270 } as never,
      0.35,
      false,
      10_090
    );
    const out = new Int16Array(480);
    applyLivingOutputOverlaysInPlace(out, 1, sid);
    expect(out.reduce((acc, s) => acc + Math.abs(s), 0)).toBeGreaterThan(0);
    detach();
    clearLivingDspState(sid);
  });

  it('v32: Turn 3 issues explicit elastic brevity override and rust-native CI runs rust-media-plane proofs', () => {
    const t3 = buildHumanMicroSpeechDirective({
      transcript: 'And now everyone is scrambling to rewrite the plan.',
      turnIndex: 3,
      env: { LIVING_SONIC_TEXTURE: 'on', HUMAN_MICRO_SPEECH_PROSODY: 'on' },
    });
    expect(t3?.cue).toContain('OVERRIDE general brevity');
    expect(t3?.cue).toContain('32-46');

    const yml = readFileSync(resolve(process.cwd(), '.github/workflows/rust-native.yml'), 'utf8');
    expect(yml).toContain('apps/rust-media-plane/**');
    expect(yml).toContain('working-directory: apps/rust-media-plane');
    expect(yml).toContain('cargo test');
  });
});
