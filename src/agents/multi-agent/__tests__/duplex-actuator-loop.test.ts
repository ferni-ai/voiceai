import { voice, llm } from '@livekit/agents';
import { AudioFrame } from '@livekit/rtc-node';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { directorSessions } from '../../../speech/tts-gateway/director/index.js';
import { withFrontierTurnNote } from '../../personas/caller-turn.js';
import {
  createMicBargeInActuator,
  DuplexMixerOutput,
  ensureDuplexMixerOutput,
} from '../duplex-mixer-output.js';
import {
  buildSessionAudioDirectPart,
  cleanupSessionFrontierRuntime,
  resolveSessionExpressiveDirective,
} from '../frontier-voice-runtime.js';
import { createHumanAudioPlane } from '../human-audio-plane.js';
import { preemptiveGenerationOverrides } from '../preemptive-tts.js';
import { createVapEndpointingActuator } from '../vap-endpointing-actuator.js';

class FakeAudioOutput extends voice.AudioOutput {
  readonly captured: AudioFrame[] = [];
  paused = false;
  cleared = 0;

  constructor() {
    super(24_000, undefined, { pause: true });
  }

  async captureFrame(frame: AudioFrame): Promise<void> {
    this.captured.push(frame);
  }

  flush(): void {}

  pause(): void {
    this.paused = true;
  }

  resume(): void {
    this.paused = false;
  }

  clearBuffer(): void {
    this.cleared += 1;
  }
}

describe('live duplex actuator loop (TurnBench 26 -> 85+)', () => {
  afterEach(() => {
    cleanupSessionFrontierRuntime('sess-act-1');
    directorSessions.clear('sess-act-1');
  });

  it('mounts DuplexMixerOutput on session.output.audio and drives duck/swell/yield states', async () => {
    const plane = createHumanAudioPlane({
      env: { DUPLEX_AUDIO_MIXER: 'on', RUST_SUBBAND_AEC: 'on' },
      sessionId: 'sess-act-1',
    });
    if (!plane) throw new Error('expected plane');

    const inner = new FakeAudioOutput();
    const session = { output: { audio: inner as voice.AudioOutput | null } };
    const mounted = ensureDuplexMixerOutput(session, plane);
    expect(mounted).toBeInstanceOf(DuplexMixerOutput);
    expect(ensureDuplexMixerOutput(session, plane)).toBe(mounted);

    const frame = new AudioFrame(new Int16Array(480).fill(500), 24_000, 1, 480);
    await session.output.audio?.captureFrame(frame);
    expect(inner.captured.length).toBeGreaterThanOrEqual(1);

    session.output.audio?.pause();
    expect(inner.paused).toBe(true);
    session.output.audio?.resume();
    expect(inner.paused).toBe(false);
    session.output.audio?.clearBuffer();
    expect(inner.cleared).toBe(1);
  });

  it('ducks on 60ms overlap, survives brief mm-hmm backchannels, ignores side-talk, and yields on sustained interrupt', () => {
    const plane = createHumanAudioPlane({
      env: { DUPLEX_AUDIO_MIXER: 'on', AIRPODS_HEAD_MOTION: 'on' },
      sessionId: 'sess-act-1',
    });
    if (!plane) throw new Error('expected plane');
    // AirPods route sets bargeInMinSpeechMs = 150 ms
    plane.ingestClientTelemetry({
      type: 'client_audio_telemetry',
      audioRoute: 'airpods',
      osAecActive: true,
      webrtcRttMs: 30,
    });

    const interrupt = vi.fn();
    const session = {
      agentState: 'speaking',
      interrupt,
      _activity: { currentSpeech: { allowInterruptions: true, interrupted: false } },
    };
    const actuator = createMicBargeInActuator(session, plane, 'sess-act-1');

    // 1. Secondary speaker side-talk -> 100% ignored (0 ducks, 0 interrupts)
    for (let t = 0; t < 400; t += 20) {
      expect(
        actuator.onMicFrame({
          frameDurationMs: 20,
          pGenuine: 0.95,
          wouldSuppress: false,
          isSecondarySpeaker: true,
          nowMs: t,
        })
      ).toBe('clear');
    }
    expect(interrupt).not.toHaveBeenCalled();

    // 2. Brief 100 ms "mm-hmm" backchannel -> ducks at 60 ms, then swells back to clear without interrupting!
    expect(
      actuator.onMicFrame({
        frameDurationMs: 20,
        pGenuine: 0.9,
        wouldSuppress: false,
        isSecondarySpeaker: false,
        nowMs: 1000,
      })
    ).toBe('clear');
    expect(
      actuator.onMicFrame({
        frameDurationMs: 40,
        pGenuine: 0.9,
        wouldSuppress: false,
        isSecondarySpeaker: false,
        nowMs: 1040,
      })
    ).toBe('ducked');
    // Caller stops talking -> releases duck back to clear after 160 ms quiet
    expect(
      actuator.onMicFrame({
        frameDurationMs: 180,
        pGenuine: 0.1,
        wouldSuppress: false,
        isSecondarySpeaker: false,
        nowMs: 1220,
      })
    ).toBe('clear');
    expect(interrupt).not.toHaveBeenCalled();

    // 3. Sustained genuine primary-speaker interrupt (160 ms >= 150 ms on AirPods) -> immediate yield!
    expect(
      actuator.onMicFrame({
        frameDurationMs: 80,
        pGenuine: 0.92,
        wouldSuppress: false,
        isSecondarySpeaker: false,
        nowMs: 2000,
      })
    ).toBe('ducked');
    expect(
      actuator.onMicFrame({
        frameDurationMs: 80,
        pGenuine: 0.92,
        wouldSuppress: false,
        isSecondarySpeaker: false,
        nowMs: 2080,
      })
    ).toBe('interrupted');
    expect(interrupt).toHaveBeenCalledTimes(1);
  });

  it('tightens LiveKit minDelay on VAP speculative shift and extends on acoustic inhale hold', () => {
    const updates: number[] = [];
    const session = {
      agentState: 'listening',
      updateOptions(opts: { turnHandling: { endpointing: { minDelay: number } } }) {
        updates.push(opts.turnHandling.endpointing.minDelay);
      },
    };
    const actuator = createVapEndpointingActuator(session, 500, 'sess-act-1');

    // Pre-silence VAP speculative shift -> drops minDelay straight to 120 ms!
    actuator.onSpeculativeTurnShift({
      pNowCaller: 0.25,
      pFutureCaller: 0.12,
      pShift: 0.78,
      pHold: 0.18,
      pBackchannel: 0.1,
      pInterrupt: 0,
      speculativeTrigger: true,
      backchannelTrigger: false,
      entropy: 2.1,
      usingOnnx: false,
      usingNativeVap: true,
    });
    expect(actuator.currentMinDelayMs()).toBe(120);

    // Trailing inhale / AirPods tilt_thinking -> extends hold to 850 ms
    actuator.onAcousticEot({
      probability: 0.3,
      threshold: 0.58,
      endTurn: false,
      recommendedWaitMs: 850,
      source: 'prosodic_acoustic_eot',
      reason: 'inhale_hold',
    });
    expect(actuator.currentMinDelayMs()).toBe(850);

    // Restores cleanly back to 500 ms when Ferni starts speaking
    actuator.restoreBaseDelay();
    expect(actuator.currentMinDelayMs()).toBe(500);
    expect(updates).toEqual([120, 850, 500]);
  });

  it('enables preemptive LLM+TTS when RUST_VAP_PROJECTION=on and remains off by default', () => {
    expect(preemptiveGenerationOverrides({})).toEqual({});
    expect(preemptiveGenerationOverrides({ RUST_VAP_PROJECTION: 'on' })).toEqual({
      preemptiveGeneration: { enabled: true, preemptiveTts: true },
    });
  });

  it('syncs expressive prosody directive to Cartesia directorSessions and injects Audio-Direct cue into ChatContext', () => {
    const env = {
      EXPRESSIVE_TTS_PROSODY: 'on',
      AUDIO_DIRECT_TURN: 'on',
      VOCAL_ENTRAINMENT: 'on',
    };
    const plane = createHumanAudioPlane({ env, sessionId: 'sess-act-1' });
    if (!plane) throw new Error('expected plane');

    const tone = new Int16Array(8_000).fill(1500);
    plane.ingestMicFrame(new AudioFrame(tone, 16_000, 1, tone.length), 1000, 0);

    const directive = resolveSessionExpressiveDirective('sess-act-1', plane, {
      env,
      personaId: 'ferni',
      baseEmotion: 'sad',
    });
    expect(directive).not.toBeNull();
    const carry = directorSessions.get('sess-act-1', 'ferni');
    expect(carry.emotion).toBe(directive?.sonicEmotion);
    expect(carry.speed).toBe(directive?.sonicSpeed);
    expect(carry.volume).toBe(directive?.sonicVolume);

    const audioPart = buildSessionAudioDirectPart(plane, { transcript: "I'm fine." }, 'sess-act-1');
    expect(audioPart?.inlineData.mimeType).toBe('audio/wav');

    const enriched = withFrontierTurnNote(llm.ChatContext.empty(), 'sess-act-1', env);
    expect(enriched.items).toHaveLength(1);
    const first = enriched.items[0];
    if (first?.type === 'message') {
      expect(first.textContent ?? '').toContain('Audio-direct turn cue');
      expect(first.textContent ?? '').toContain('tone_ambiguous_short_reply');
    }
  });
});
