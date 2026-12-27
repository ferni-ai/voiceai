/**
 * Frontier v52: Playout-clock-synchronized 16 kHz reference feed for Rust `SubbandAec`.
 *
 * Verifies:
 * 1. `RefRing` holds > 2 s of queued Sonic TTS (up to 16 s) without wrapping, supports exact
 *    `readPcm`, mixes room + clip audio, and truncates unplayed tail on `clearQueue()`.
 * 2. `installSelfVoiceGate` activates playout-clock ref sync when `RUST_SUBBAND_AEC=on` even with
 *    `SELF_VOICE_GATE=off`, and `DuplexMixerOutput.captureFrame` yields reference pushing to `RefRing`.
 * 3. `micFrameTap` feeds 1x playout-aligned 16 kHz reference frames across a 10x-speed TTS burst,
 *    suppresses single-talk echo INCLUDING post-speech echo tails after `agentState` flips to
 *    `'listening'`, and passes genuine double-talk caller speech untouched.
 */
import { AudioFrame } from '@livekit/rtc-node';
import { voice } from '@livekit/agents';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isEchoSuppressedNow } from '../../shared/echo-suppression-state.js';
import { DuplexMixerOutput } from '../duplex-mixer-output.js';
import type { HumanAudioPlane } from '../human-audio-plane.js';
import {
  buildPlayoutReferenceFrame,
  isPlayoutClockRefActive,
  markPlayoutClockRefActive,
  pushPlayoutReferenceForMicFrame,
} from '../self-voice-gate/playout-ref-sync.js';
import { MediaClock } from '../self-voice-gate/media-clock.js';
import { RefRing, tapAudioSource } from '../self-voice-gate/reference-tap.js';
import {
  getSessionHumanAudioPlane,
  installSelfVoiceGate,
  micFrameTap,
  tapClipSource,
} from '../self-voice-gate/session-gate.js';

class FakeAudioSource {
  queuedDuration = 0;
  async captureFrame(_frame: AudioFrame): Promise<void> {}
  clearQueue(): void {}
}

class FakeAudioOutput extends voice.AudioOutput {
  captured = 0;
  constructor() {
    super(16_000, undefined, { pause: true });
  }
  async captureFrame(frame: AudioFrame): Promise<void> {
    await super.captureFrame(frame);
    this.captured += 1;
  }
  flush(): void {}
  clearBuffer(): void {}
}

afterEach(() => {
  vi.useRealTimers();
});

describe('frontier v52: playout-clock-synced Rust SubbandAec', () => {
  it('1. RefRing stores 6 s of queued burst TTS without wrap, mixes room+clip, and truncates on clearQueue', async () => {
    let t = 1000;
    const roomSource = new FakeAudioSource();
    const clipSource = new FakeAudioSource();
    const room = new RefRing();
    const clip = new RefRing();
    tapAudioSource(roomSource, room, { now: () => t });
    tapAudioSource(clipSource, clip, { now: () => t });

    await Promise.all(
      Array.from({ length: 60 }, (_, i) => {
        const pcm = new Int16Array(1600).fill(i === 0 ? 5000 : 2000);
        return roomSource.captureFrame(new AudioFrame(pcm, 16_000, 1, 1600));
      })
    );
    expect(room.readPcm(1000, 160)[0]).toBe(5000);
    expect(room.readPcm(6900, 160)[0]).toBe(2000);

    await clipSource.captureFrame(new AudioFrame(new Int16Array(160).fill(1500), 16_000, 1, 160));
    const mixed = buildPlayoutReferenceFrame(room, clip, 1000, 160);
    expect(mixed.sampleRate).toBe(16_000);
    expect(mixed.data[0]).toBe(6500);

    t = 2500;
    roomSource.clearQueue();
    expect(room.readPcm(2400, 160)[0]).toBe(2000);
    expect(room.readPcm(2500, 160)[0]).toBe(0);
  });

  it('2. DuplexMixerOutput skips bursty TTS pushReferenceFrame once RefRing playout sync is active', async () => {
    const pushRef = vi.fn();
    const fakePlane = {
      flags: { vocalEntrainment: false, duplexAudioMixer: true },
      perception: null,
      mixer: {
        setOverlapState: vi.fn(),
        setCallerActivity: vi.fn(),
        setEntrainmentGainDb: vi.fn(),
      },
      pushReferenceFrame: pushRef,
      setOverlapState: vi.fn(),
    } as unknown as HumanAudioPlane;

    const inner = new FakeAudioOutput();
    const mixer = new DuplexMixerOutput(inner, fakePlane);
    const f = new AudioFrame(new Int16Array(320).fill(1200), 16_000, 1, 320);

    // Before playout-clock sync is active (standalone unit tests), DuplexMixerOutput pushes directly.
    await mixer.captureFrame(f);
    expect(pushRef).toHaveBeenCalledTimes(1);

    // Once RefRing playout sync is attached, DuplexMixerOutput no longer bursts unpaced TTS chunks.
    markPlayoutClockRefActive(fakePlane);
    await mixer.captureFrame(f);
    expect(pushRef).toHaveBeenCalledTimes(1);
    expect(inner.captured).toBe(2);
  });

  it('3. feeds 1x playout-aligned 16 kHz slices across a 10x TTS burst and suppresses post-speech echo tail after agentState=listening', async () => {
    vi.useFakeTimers({ toFake: ['performance'] });
    const roomSource = new FakeAudioSource();
    const clipSource = new FakeAudioSource();
    const session: {
      agentState: string;
      output: { audio: unknown };
      on: ReturnType<typeof vi.fn>;
    } = {
      agentState: 'speaking',
      output: { audio: { nextInChain: { audioSource: roomSource } } },
      on: vi.fn(),
    };

    installSelfVoiceGate(
      {
        session,
        sessionWithEvents: session,
        sessionId: 'sess-v52-tail',
        userId: 'user-v52',
        sessionEventHandlers: [],
        cleanupFunctions: [],
      } as never,
      { RUST_SUBBAND_AEC: 'on', RUST_ACOUSTIC_EOT: 'on' }
    );
    tapClipSource(session, clipSource, { RUST_SUBBAND_AEC: 'on' });

    const plane = getSessionHumanAudioPlane(session);
    expect(plane).toBeDefined();
    if (!plane) return;
    expect(isPlayoutClockRefActive(plane)).toBe(true);

    // Burst 500 ms of audio ALL AT ONCE at t=0 (10x Sonic TTS speed).
    await Promise.all(
      Array.from({ length: 5 }, (_, i) => {
        const pcm = new Int16Array(1600).fill((i + 1) * 1000);
        return roomSource.captureFrame(new AudioFrame(pcm, 16_000, 1, 1600));
      })
    );

    // Spy on 1x playout reference pushes and simulate SubbandAec reporting single-talk echo
    // during both speaking AND post-speech tail (`agentState='listening'`), then double-talk.
    const refPeaks: number[] = [];
    const origPush = plane.pushReferenceFrame;
    plane.pushReferenceFrame = (f: AudioFrame) => {
      refPeaks.push(f.data[0] ?? 0);
      origPush(f);
    };

    let mockSuppress = false;
    let mockDoubleTalk = false;
    plane.ingestMicFrame = (f: AudioFrame) => ({
      cleanedFrame: f,
      report: null,
      vapProjection: null,
      pGenuine: mockSuppress && !mockDoubleTalk ? 0.08 : 0.95,
      isDoubleTalk: mockDoubleTalk,
      wouldSuppress: mockSuppress,
    });

    const backchannel = { processAudioFrame: vi.fn() };
    const loudMic = new AudioFrame(new Int16Array(320).fill(4000), 16_000, 1, 320);

    // Step 1: Walk 25 x 20 ms frames (0..500 ms) at 1x real time -> RefRing plays chunks 1..5 in exact lockstep.
    mockSuppress = true;
    for (let k = 0; k < 25; k++) {
      vi.advanceTimersByTime(20);
      const out = micFrameTap(session, loudMic, backchannel);
      expect(out.data.every((s) => s === 0)).toBe(true);
    }
    expect(refPeaks[0]).toBe(1000);
    expect(refPeaks[5]).toBe(2000);
    expect(refPeaks[10]).toBe(3000);
    expect(refPeaks[15]).toBe(4000);
    expect(refPeaks[20]).toBe(5000);
    expect(isEchoSuppressedNow(session)).toBe(true);
    expect(backchannel.processAudioFrame).not.toHaveBeenCalled();

    // Step 2: Frame 26 at t=520 ms (agentState='listening', RefRing now 0, 180 ms echo tail arriving!)
    // Post-speech echo tail MUST STILL BE SUPPRESSED even with agentState='listening'!
    vi.advanceTimersByTime(20);
    session.agentState = 'listening';
    mockSuppress = true;
    mockDoubleTalk = false;
    const outTail = micFrameTap(session, loudMic, backchannel);
    expect(refPeaks[25]).toBe(0);
    expect(outTail.data.every((s) => s === 0)).toBe(true);
    expect(isEchoSuppressedNow(session)).toBe(true);
    expect(backchannel.processAudioFrame).not.toHaveBeenCalled();

    // Step 3: Double-talk barge-in -> MUST pass untouched to STT and backchannel!
    vi.advanceTimersByTime(20);
    mockSuppress = true;
    mockDoubleTalk = true;
    const outDt = micFrameTap(session, loudMic, backchannel);
    expect(outDt).toBe(loudMic);
    expect(isEchoSuppressedNow(session)).toBe(false);
    expect(backchannel.processAudioFrame).toHaveBeenCalledTimes(1);

    // Verify helper directly across a 48 kHz WebRTC frame (resamples 960 -> 320 samples @ 16 kHz).
    const room = new RefRing();
    const clip = new RefRing();
    const clock = new MediaClock(48_000);
    room.write(new AudioFrame(new Int16Array(320).fill(3333), 16_000, 1, 320), 0);
    const seen: AudioFrame[] = [];
    const mockPlane = {
      pushReferenceFrame: (f: AudioFrame) => seen.push(f),
    } as unknown as HumanAudioPlane;
    markPlayoutClockRefActive(mockPlane);
    const mic48 = new AudioFrame(new Int16Array(960), 48_000, 1, 960);
    pushPlayoutReferenceForMicFrame(mockPlane, room, clip, clock.stamp(960, 20), mic48);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.sampleRate).toBe(16_000);
    expect(seen[0]?.samplesPerChannel).toBe(320);
    expect(seen[0]?.data[0]).toBe(3333);
  });

  it('4. Opus-phase-immune GateV0 envelope suppression silences phase-scrambled -18 dB speakerphone echo + tail and passes double-talk', async () => {
    vi.useFakeTimers({ toFake: ['performance'] });
    const roomSource = new FakeAudioSource();
    const session: {
      agentState: string;
      output: { audio: unknown };
      on: ReturnType<typeof vi.fn>;
    } = {
      agentState: 'speaking',
      output: { audio: { nextInChain: { audioSource: roomSource } } },
      on: vi.fn(),
    };

    installSelfVoiceGate(
      {
        session,
        sessionWithEvents: session,
        sessionId: 'sess-v53-opus-echo',
        userId: 'user-v53',
        sessionEventHandlers: [],
        cleanupFunctions: [],
      } as never,
      { RUST_SUBBAND_AEC: 'on', RUST_ACOUSTIC_EOT: 'on' }
    );

    const plane = getSessionHumanAudioPlane(session);
    expect(plane).toBeDefined();
    if (!plane) return;
    // Simulate Opus MDCT phase scrambling where phase-coherent NLMS fails open (wouldSuppress=false).
    plane.ingestMicFrame = (f: AudioFrame) => ({
      cleanedFrame: f,
      report: null,
      vapProjection: null,
      pGenuine: 0.9,
      isDoubleTalk: false,
      wouldSuppress: false,
    });

    // Burst 2.8 s of modulated speech bursts ALL AT ONCE at t=0 (10x Sonic TTS speed).
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
    const hopAmps: number[] = [];
    await Promise.all(
      Array.from({ length: 280 }, (_, h) => {
        const amp = h % 37 < 22 ? 5000 + 3500 * Math.sin(h * 0.6) : 0;
        hopAmps.push(amp);
        const ref = new Int16Array(160).map(() => Math.round(rand() * amp));
        return roomSource.captureFrame(new AudioFrame(ref, 16_000, 1, 160));
      })
    );

    const backchannel = { processAudioFrame: vi.fn() };
    const echoDelayHops = 16; // 160 ms speakerphone lag
    let suppressedEchoHops = 0;
    let suppressedTailHops = 0;
    let passedDoubleTalkHops = 0;

    // Walk 310 hops (3.1 s):
    // - Hops 160..220: pure phase-scrambled -18 dB echo (independent noise carrier!) -> MUST SUPPRESS
    // - Hops 225..245: loud caller double-talk (+18 dB over echo) -> MUST PASS
    // - Hops 280..295: post-speech echo tail (agentState='listening') -> MUST SUPPRESS
    for (let h = 0; h < 310; h++) {
      vi.advanceTimersByTime(10);
      session.agentState = h < 280 ? 'speaking' : 'listening';
      const delayedAmp = h >= echoDelayHops ? (hopAmps[h - echoDelayHops] ?? 0) : 0;
      const isDoubleTalk = h >= 225 && h < 245;
      const mic = new Int16Array(160).map((_, i) => {
        // Phase-scrambled echo: same 10 ms envelope (-18 dB = /8) with fresh uncorrelated waveform!
        const echoSample = rand() * (delayedAmp / 8);
        const callerSample = isDoubleTalk
          ? Math.sin((2 * Math.PI * 480 * (h * 160 + i)) / 16_000) * 11_000
          : 0;
        return Math.round(echoSample + callerSample + rand() * 15);
      });
      const inFrame = new AudioFrame(mic, 16_000, 1, 160);
      const outFrame = micFrameTap(session, inFrame, backchannel);
      const zeroed = outFrame !== inFrame && outFrame.data.every((s) => s === 0);

      if (h >= 160 && h < 220 && delayedAmp > 0 && zeroed) suppressedEchoHops += 1;
      if (isDoubleTalk && !zeroed) passedDoubleTalkHops += 1;
      if (h >= 280 && h < 295 && delayedAmp > 0 && zeroed) suppressedTailHops += 1;
    }

    expect(suppressedEchoHops).toBeGreaterThanOrEqual(30);
    expect(suppressedTailHops).toBeGreaterThanOrEqual(6);
    expect(passedDoubleTalkHops).toBeGreaterThanOrEqual(18);
  });
});
