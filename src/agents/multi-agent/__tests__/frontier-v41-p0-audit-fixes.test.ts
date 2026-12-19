import { describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { voice } from '@livekit/agents';
import { AudioFrame } from '@livekit/rtc-node';
import { analyzeAudio } from '../../../speech/human-listening-pipeline/analyzers.js';
import { CaptionFilter } from '../../personas/caption-filter.js';
import {
  feedAcousticSceneFrame,
  getSessionAcousticScene,
  installAcousticSceneMirror,
} from '../acoustic-scene-mirror.js';
import { DuplexMixerOutput } from '../duplex-mixer-output.js';
import { buildHumanDelightCue } from '../human-delight-engine.js';
import { buildHumanMicroSpeechDirective } from '../human-micro-speech.js';
import type { HumanAudioPlane } from '../human-audio-plane.js';
import { evaluateAcousticReflex } from '../persona-acoustic-signature.js';
import { ResumeBufferOutput } from '../resume-buffer.js';
import { installSelfVoiceGate, micFrameTap } from '../self-voice-gate/session-gate.js';
import { attachSmartTurnVadEot, isSmartTurnHoldActive } from '../smart-turn-vad-eot.js';
import { installSpeculativeTurnActuator } from '../speculative-turn-actuator.js';
import { overlapHoldFloorForSession } from '../turn-taking-wiring.js';

class StubAudioOutput extends voice.AudioOutput {
  captured = 0;
  cleared = 0;
  constructor() {
    super(16_000, undefined, { pause: true });
  }
  async captureFrame(): Promise<void> {
    this.captured += 1;
  }
  flush(): void {}
  clearBuffer(): void {
    this.cleared += 1;
  }
  pause(): void {}
  resume(): void {}
}

describe('Frontier v41 P0 deep audit fixes', () => {
  it('never injects laughter or celebration on grief or pet death', () => {
    const env = {
      HUMAN_MICRO_SPEECH_PROSODY: 'on',
      LIVING_SONIC_TEXTURE: 'on',
      HUMAN_DELIGHT_PRESENCE: 'on',
    };
    const dogDied = buildHumanMicroSpeechDirective({
      personaId: 'ferni',
      transcript: 'My dog died last night.',
      turnIndex: 2,
      env,
    });
    expect(dogDied?.mood).toBe('heavy');
    expect(dogDied?.allowLaughterTag).toBe(false);
    expect(dogDied?.cue).not.toContain('[laughter]');

    const dadGrief = buildHumanDelightCue({
      personaId: 'ferni',
      mood: 'casual',
      turnIndex: 2,
      transcript: 'My dad passed away two years ago.',
      env,
    });
    expect(dadGrief).toBeNull();
  });

  it('maps Rust AcousticSceneCue kinds in evaluateAcousticReflex', () => {
    expect(evaluateAcousticReflex('ferni', 'laughter_burst', 0.8)?.kind).toBe('laughter');
    expect(evaluateAcousticReflex('ferni', 'sniffle_or_cry', 0.8)?.kind).toBe('sigh');
    expect(evaluateAcousticReflex('ferni', 'pre_speech_inhale', 0.8)?.kind).toBe('gasp');
  });

  it('prevents normal dBFS speech from falsely tripping quiet/tears alerts', async () => {
    const prev = process.env.HUMAN_LISTENING_ENERGY_DB;
    process.env.HUMAN_LISTENING_ENERGY_DB = 'on';
    try {
      const res = await analyzeAudio('sess-v41-dbfs', {
        sessionId: 'sess-v41-dbfs',
        turnNumber: 1,
        text: 'My sister loves hiking and old movies.',
        prosodyFeatures: {
          energyMean: -18,
          jitter: 0.025,
          shimmer: 0.14,
          voiceQuality: 'trembling',
        },
      });
      expect(res.volumeDynamics?.onSensitiveTopic).toBe(false);
      expect(res.tremor?.possibleTears).toBe(false);
    } finally {
      if (prev === undefined) delete process.env.HUMAN_LISTENING_ENERGY_DB;
      else process.env.HUMAN_LISTENING_ENERGY_DB = prev;
    }
  });

  it('strips underscore cues like [deep_breath] in CaptionFilter', () => {
    const filter = new CaptionFilter();
    const out = filter.push('[deep_breath] Yeah, that makes sense.') + filter.flush();
    expect(out).toBe('Yeah, that makes sense.');
  });

  it('walks through DuplexMixerOutput to invoke ResumeBufferOutput.holdFloorForOverlap', () => {
    const inner = new StubAudioOutput();
    const resumeBuf = new ResumeBufferOutput(inner, {
      sessionId: 'sess-v41-wrap',
      env: { BARGE_IN_PAUSE_HOLD: 'on', FULL_DUPLEX_OVERLAP_ARBITER: 'on' },
    });
    const spy = vi.spyOn(resumeBuf, 'holdFloorForOverlap');
    const fakePlane = {
      flags: { duplexAudioMixer: true, vocalEntrainment: false },
      mixer: {},
      pushReferenceFrame: vi.fn(),
      setOverlapState: vi.fn(),
    } as unknown as HumanAudioPlane;
    const duplex = new DuplexMixerOutput(resumeBuf, fakePlane, null, 'sess-v41-wrap');
    const session = { output: { audio: duplex } };
    const hold = overlapHoldFloorForSession(session, { FULL_DUPLEX_OVERLAP_ARBITER: 'on' });
    hold?.({
      classification: 'backchannel',
      action: 'hold_floor',
      shouldInterrupt: false,
      targetYieldMs: 0,
      confidence: 0.9,
      reason: 'test',
    });
    expect(spy).toHaveBeenCalledWith('backchannel');
  });

  it('preserves crisp 16 kHz consonant ZCR so assertive floor-take triggers under 350 ms while low-ZCR backchannel survives', () => {
    const events = new EventEmitter();
    const inner = new StubAudioOutput();
    const interrupt = vi.fn();
    const session = {
      agentState: 'speaking',
      _activity: { currentSpeech: { allowInterruptions: true, interrupted: false } },
      output: { audio: inner },
      interrupt,
      updateOptions: vi.fn(),
    };
    const env = {
      DUPLEX_AUDIO_MIXER: 'on',
      DUPLEX_FAST_BARGE_IN_FLUSH: 'on',
      DUPLEX_FAST_YIELD: 'on',
      RUST_SUBBAND_AEC: 'on',
    };
    installSelfVoiceGate(
      {
        session,
        sessionWithEvents: events,
        sessionId: 'sess-v41-zcr',
        userId: 'user-v41',
        sessionEventHandlers: [],
        cleanupFunctions: [],
      } as never,
      env
    );
    const samplesPer20ms = 320;
    // 1. Low-ZCR voiced vowel backchannel (~250 Hz => raw ZCR 0.031, RMS ~ -22 dBFS) for 500 ms -> MUST SURVIVE!
    const vowelBuf = new Int16Array(samplesPer20ms);
    for (let i = 0; i < samplesPer20ms; i++) {
      vowelBuf[i] = Math.round(Math.sin((2 * Math.PI * 250 * i) / 16_000) * 3500);
    }
    const vowelFrame = new AudioFrame(vowelBuf, 16_000, 1, samplesPer20ms);
    for (let k = 0; k < 25; k++) {
      micFrameTap(session, vowelFrame, null);
    }
    expect(interrupt).not.toHaveBeenCalled();

    // 2. Quiet reset (500 ms) then crisp 16 kHz consonant burst (~2,000 Hz => raw ZCR 0.25) for 240 ms -> MUST YIELD!
    const quietFrame = new AudioFrame(new Int16Array(samplesPer20ms), 16_000, 1, samplesPer20ms);
    for (let k = 0; k < 25; k++) {
      micFrameTap(session, quietFrame, null);
    }
    const consonantBuf = new Int16Array(samplesPer20ms);
    for (let i = 0; i < samplesPer20ms; i++) {
      consonantBuf[i] = Math.round(Math.sin((2 * Math.PI * 2000 * i) / 16_000) * 8000);
    }
    const consonantFrame = new AudioFrame(consonantBuf, 16_000, 1, samplesPer20ms);
    for (let k = 0; k < 12; k++) {
      micFrameTap(session, consonantFrame, null);
    }
    expect(interrupt).toHaveBeenCalledTimes(1);
  });

  it('prevents SpeculativeTurnActuator from clobbering an active Smart-Turn trailing setup hold', () => {
    const events = new EventEmitter();
    const minDelays: number[] = [];
    const session = {
      agentState: 'listening',
      updateOptions: (opts: { turnHandling: { endpointing: { minDelay: number } } }) => {
        minDelays.push(opts.turnHandling.endpointing.minDelay);
      },
    };
    const env = {
      SMART_TURN_VAD_EOT: 'on',
      SPECULATIVE_PREWARM_ACTUATOR: 'on',
    };
    const endpointActuator = {
      onAcousticEot: (ev: { recommendedWaitMs: number }) => {
        minDelays.push(ev.recommendedWaitMs);
        return ev.recommendedWaitMs;
      },
      onSpeculativeTurnShift: vi.fn(),
      restoreBaseDelay: vi.fn(),
    };
    attachSmartTurnVadEot(
      {
        session,
        sessionWithEvents: events,
        sessionId: 'sess-v41-hold',
        userId: 'u1',
        sessionEventHandlers: [],
        cleanupFunctions: [],
      } as never,
      {
        flags: { rustAcousticEot: true },
        perception: null,
        evaluateEndOfTurn: () => ({
          endTurn: true,
          probability: 0.9,
          threshold: 0.5,
          recommendedWaitMs: 120,
          source: 'fallback',
          reason: 'test',
        }),
      },
      endpointActuator as never,
      env
    );
    installSpeculativeTurnActuator(
      {
        session,
        sessionWithEvents: events,
        sessionId: 'sess-v41-hold',
        userId: 'u1',
        sessionEventHandlers: [],
        cleanupFunctions: [],
      } as never,
      env
    );
    events.emit('user_input_transcribed', {
      transcript: 'Biscuit chewed my charger this morning.',
      isFinal: true,
    });
    expect(isSmartTurnHoldActive('sess-v41-hold')).toBe(true);
    // Should hold at 1200 ms and never drop to 60 ms
    expect(minDelays).toContain(1200);
    expect(minDelays).not.toContain(60);
  });

  it('keeps AcousticSceneMirror whisper detection invariant at 48 kHz', () => {
    const session = {};
    const detach = installAcousticSceneMirror(session, 'sess-v41-scene48', {
      ACOUSTIC_SCENE_MIRROR: 'on',
    });
    // 2,400 Hz soft whisper (~ -34 dBFS) at 48 kHz => 16 kHz-equivalent ZCR = 0.30 (>= 0.22)
    const n = 960; // 20 ms @ 48 kHz
    const pcm = new Int16Array(n);
    for (let i = 0; i < n; i++) {
      pcm[i] = Math.round(Math.sin((2 * Math.PI * 2400 * i) / 48_000) * 900);
    }
    for (let k = 0; k < 25; k++) {
      feedAcousticSceneFrame(session, pcm, {
        hasVoiceActivity: true,
        frameDurationMs: 20,
        sampleRate: 48_000,
      });
    }
    expect(getSessionAcousticScene('sess-v41-scene48')?.scene).toBe('whisper_quiet');
    detach?.();
  });
});
