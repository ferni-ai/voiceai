import { afterEach, describe, expect, it, vi } from 'vitest';
import { audioService } from '../../src/services/audio.service.js';
import { VoiceAnalyzer } from '../../src/services/voice-analyzer.service.js';
import { getBreathSync } from '../../src/systems/breath-sync.js';

describe('Phase 3 audio, voice-analyzer, and breath-sync runtime perf & safety', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
  });

  it('audioService reuses frequency and time-domain Uint8Array buffers across frames', () => {
    const freqRefs: Uint8Array[] = [];
    const timeRefs: Uint8Array[] = [];
    const fakeAnalyser = {
      frequencyBinCount: 16,
      fftSize: 32,
      getByteFrequencyData: vi.fn((arr: Uint8Array) => {
        freqRefs.push(arr);
        arr.fill(64);
      }),
      getByteTimeDomainData: vi.fn((arr: Uint8Array) => {
        timeRefs.push(arr);
        arr.fill(128);
      }),
    };

    const internal = audioService as unknown as { analyser: unknown };
    const prev = internal.analyser;
    internal.analyser = fakeAnalyser;
    try {
      expect(audioService.getCurrentVolume()).toBeGreaterThan(0);
      expect(audioService.getCurrentVolume()).toBeGreaterThan(0);
      expect(freqRefs).toHaveLength(2);
      expect(freqRefs[0]).toBe(freqRefs[1]);

      expect(audioService.getRmsVolume()).toBe(0);
      expect(audioService.getRmsVolume()).toBe(0);
      expect(timeRefs).toHaveLength(2);
      expect(timeRefs[0]).toBe(timeRefs[1]);
    } finally {
      internal.analyser = prev;
    }
  });

  it('VoiceAnalyzer.stop() does not stop external stream tracks from startFromStream, and skips analyze while hidden', async () => {
    const trackStop = vi.fn();
    const fakeTrack = { stop: trackStop } as unknown as MediaStreamTrack;
    const fakeStream = { getTracks: () => [fakeTrack] } as unknown as MediaStream;

    const getByteTimeDomainData = vi.fn();
    const getByteFrequencyData = vi.fn();
    const fakeAnalyser = {
      fftSize: 256,
      smoothingTimeConstant: 0.8,
      frequencyBinCount: 128,
      disconnect: vi.fn(),
      connect: vi.fn(),
      getByteTimeDomainData,
      getByteFrequencyData,
    };
    const fakeSource = { connect: vi.fn(), disconnect: vi.fn() };
    const fakeCtx = {
      createAnalyser: () => fakeAnalyser,
      createMediaStreamSource: () => fakeSource,
      close: vi.fn(),
    };
    vi.stubGlobal(
      'AudioContext',
      vi.fn(function AudioContextMock() {
        return fakeCtx;
      })
    );

    const analyzer = new VoiceAnalyzer({ updateInterval: 1000 });
    await analyzer.startFromStream(fakeStream);

    // While hidden, analyze() must be a no-op
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    (analyzer as unknown as { analyze: () => void }).analyze();
    expect(getByteTimeDomainData).not.toHaveBeenCalled();

    // External LiveKit stream tracks must NOT be stopped when analyzer stops
    analyzer.stop();
    expect(trackStop).not.toHaveBeenCalled();

    // Owned microphone tracks from startMicrophone() MUST still be stopped on stop()
    const ownedTrackStop = vi.fn();
    const ownedStream = {
      getTracks: () => [{ stop: ownedTrackStop }],
    } as unknown as MediaStream;
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: vi.fn().mockResolvedValue(ownedStream) },
      configurable: true,
    });
    await analyzer.startMicrophone();
    analyzer.stop();
    expect(ownedTrackStop).toHaveBeenCalledTimes(1);
  });

  it('BreathSyncManager.stop() cancels an active rate transition rAF', () => {
    const cancelSpy = vi.spyOn(globalThis, 'cancelAnimationFrame');
    let nextId = 100;
    vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(() => ++nextId);

    const breath = getBreathSync();
    breath.start();
    breath.returnToAmbient();
    breath.stop();

    expect(cancelSpy).toHaveBeenCalledWith(101);
  });
});
