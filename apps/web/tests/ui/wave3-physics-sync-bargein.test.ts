import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cardPress } from '../../src/systems/micro-interactions.js';
import { animateSpring, getPresetPhysics } from '../../src/systems/physics.js';
import { haptics } from '../../src/utils/haptics.js';
import { VoiceAnalyzer } from '../../src/services/voice-analyzer.service.js';
import { audioService } from '../../src/services/audio.service.js';

describe('Wave 3 physics stability, haptics, and audio buffer guarantees', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('animateSpring stays finite on stiff tooltip preset across dropped 64 ms frames', () => {
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const rafQueue: FrameRequestCallback[] = [];
    vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(() => {});

    const values: number[] = [];
    const cancel = animateSpring(0, 1, getPresetPhysics('tooltip').spring, (v) => values.push(v));

    for (let i = 0; i < 12 && rafQueue.length > 0; i++) {
      now += 64; // worst-case dropped frame
      const cb = rafQueue.shift()!;
      cb(now);
    }
    cancel();

    expect(values.length).toBeGreaterThan(0);
    expect(values.every((v) => Number.isFinite(v) && Math.abs(v) < 5)).toBe(true);
  });

  it('cardPress shrinks gently instead of exploding on low intensity', () => {
    const el = document.createElement('div');
    cardPress(el, { intensity: 0.5, haptic: false });
    expect(el.style.transform).toBe('scale(0.9900)');
    cardPress(el, { intensity: 0, haptic: false });
    expect(el.style.transform).toBe('scale(0.9960)');
  });

  it('ferni.acknowledgment haptic emits non-zero vibration pulses', () => {
    const vibrate = vi.fn(() => true);
    Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true });
    // Trigger acknowledgment pattern via public API if supported, or inspect patternToVibration
    const seq = (
      haptics as unknown as {
        patternToVibration: (p: { duration: number; gap: number; intensity: number }) => number[];
      }
    ).patternToVibration({
      duration: 40,
      gap: 40,
      intensity: 0.4,
    });
    expect(seq[0]).toBeGreaterThanOrEqual(10);
    expect(seq[2]).toBeGreaterThanOrEqual(10);
  });

  it('VoiceAnalyzer.stop() preserves caller-owned MediaStream tracks', async () => {
    const trackStop = vi.fn();
    const fakeStream = { getTracks: () => [{ stop: trackStop }] } as unknown as MediaStream;
    const fakeAnalyser = {
      fftSize: 256,
      smoothingTimeConstant: 0.8,
      frequencyBinCount: 128,
      disconnect: vi.fn(),
      getByteTimeDomainData: vi.fn(),
      getByteFrequencyData: vi.fn(),
    };
    const fakeSource = { connect: vi.fn(), disconnect: vi.fn() };
    const FakeAudioContext = vi.fn(function FakeAudioContextImpl() {
      return {
        createAnalyser: () => fakeAnalyser,
        createMediaStreamSource: () => fakeSource,
        close: vi.fn(),
      };
    });
    vi.stubGlobal('AudioContext', FakeAudioContext);

    const analyzer = new VoiceAnalyzer();
    await analyzer.startFromStream(fakeStream);
    analyzer.stop();

    expect(trackStop).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('VoiceAnalyzer reports a short silence right after it starts, not the time since 1970', async () => {
    vi.setSystemTime(new Date('2026-12-27T12:00:00Z'));
    const fakeAnalyser = {
      fftSize: 256,
      smoothingTimeConstant: 0.8,
      frequencyBinCount: 128,
      disconnect: vi.fn(),
      getByteTimeDomainData: (buf: Uint8Array) => buf.fill(128), // a silent waveform
      getByteFrequencyData: (buf: Uint8Array) => buf.fill(0),
    };
    const fakeSource = { connect: vi.fn(), disconnect: vi.fn() };
    vi.stubGlobal(
      'AudioContext',
      vi.fn(function FakeAudioContextImpl() {
        return {
          sampleRate: 48_000,
          createAnalyser: () => fakeAnalyser,
          createMediaStreamSource: () => fakeSource,
          close: vi.fn(),
        };
      })
    );
    try {
      const analyzer = new VoiceAnalyzer();
      await analyzer.startFromStream({ getTracks: () => [] } as unknown as MediaStream);
      vi.advanceTimersByTime(48); // three 16 ms analysis frames
      const { isSpeaking, silenceDuration } = analyzer.getMetrics();
      analyzer.stop();

      expect(isSpeaking).toBe(false);
      expect(silenceDuration).toBeGreaterThanOrEqual(0);
      expect(silenceDuration).toBeLessThanOrEqual(100);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('audioService.getCurrentVolume() reuses its pre-allocated frequency buffer across frames', () => {
    const seenBuffers: Uint8Array[] = [];
    const fakeAnalyser = {
      frequencyBinCount: 64,
      getByteFrequencyData: (buf: Uint8Array) => {
        seenBuffers.push(buf);
        buf.fill(80);
      },
    };
    const svc = audioService as unknown as {
      analyser: typeof fakeAnalyser | null;
      freqBuf: Uint8Array | null;
    };
    const prevAnalyser = svc.analyser;
    const prevBuf = svc.freqBuf;
    svc.analyser = fakeAnalyser;
    svc.freqBuf = null;
    try {
      const v1 = audioService.getCurrentVolume();
      const v2 = audioService.getCurrentVolume();
      expect(v1).toBeGreaterThan(0);
      expect(v2).toBe(v1);
      expect(seenBuffers).toHaveLength(2);
      expect(seenBuffers[0]).toBe(seenBuffers[1]);
    } finally {
      svc.analyser = prevAnalyser;
      svc.freqBuf = prevBuf;
    }
  });
});
