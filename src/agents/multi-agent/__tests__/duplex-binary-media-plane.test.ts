import { AudioFrame } from '@livekit/rtc-node';
import { voice } from '@livekit/agents';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BinaryMediaPlaneClient } from '../rust-media-plane-binary.js';
import type { HumanAudioPlane } from '../human-audio-plane.js';

const mockGetBinaryClient = vi.hoisted(() =>
  vi.fn<(sessionId: string) => BinaryMediaPlaneClient | null>(() => null)
);

vi.mock('../frontier-voice-runtime.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../frontier-voice-runtime.js')>();
  return {
    ...actual,
    getSessionBinaryMediaPlaneClient: mockGetBinaryClient,
  };
});

import { DuplexMixerOutput } from '../duplex-mixer-output.js';
import {
  cleanupSessionFrontierRuntime,
  getSessionBinaryMediaPlaneClient,
} from '../frontier-voice-runtime.js';

class StubAudioOutput extends voice.AudioOutput {
  captured: AudioFrame[] = [];
  cleared = 0;

  constructor() {
    super(24_000, undefined, { pause: true });
  }

  override async captureFrame(frame: AudioFrame): Promise<void> {
    this.captured.push(frame);
  }

  override flush(): void {
    // no-op
  }

  override pause(): void {
    // no-op
  }

  override resume(): void {
    // no-op
  }

  override clearBuffer(): void {
    this.cleared += 1;
  }
}

function makePlane(): HumanAudioPlane {
  return {
    flags: {
      vocalEntrainment: false,
      duplexAudioMixer: true,
      airpodsHeadMotion: false,
    },
    mixer: {},
    perception: null,
    telemetry: { getCurrentTuning: () => ({ route: 'headset', bargeInMinSpeechMs: 360 }) },
    pushReferenceFrame: vi.fn(),
    setOverlapState: vi.fn(),
  } as unknown as HumanAudioPlane;
}

function makeFrame(samples = 480): AudioFrame {
  const data = new Int16Array(samples);
  data.fill(1024);
  return new AudioFrame(data, 24_000, 1, samples);
}

describe('DuplexMixerOutput binary Rust media-plane wiring', () => {
  afterEach(() => {
    mockGetBinaryClient.mockReset();
    mockGetBinaryClient.mockReturnValue(null);
    cleanupSessionFrontierRuntime('test-bin-session');
  });

  it('returns null from getSessionBinaryMediaPlaneClient when no sidecar is active', () => {
    expect(getSessionBinaryMediaPlaneClient('non-existent-session')).toBeNull();
  });

  it('forwards beginReply, pushSpeechPcm, and immediateHardCut when binary client is active', async () => {
    const beginReply = vi.fn(async () => undefined);
    const pushSpeechPcm = vi.fn(async () => 20);
    const immediateHardCut = vi.fn(async () => 40);
    mockGetBinaryClient.mockReturnValue({
      beginReply,
      pushSpeechPcm,
      immediateHardCut,
    } as unknown as BinaryMediaPlaneClient);

    const inner = new StubAudioOutput();
    const mixer = new DuplexMixerOutput(inner, makePlane(), null, 'test-bin-session');

    await mixer.captureFrame(makeFrame());
    await mixer.captureFrame(makeFrame());
    expect(beginReply).toHaveBeenCalledTimes(1);
    expect(pushSpeechPcm).toHaveBeenCalledTimes(2);
    expect(inner.captured).toHaveLength(2);

    mixer.immediateYieldFlush({});
    expect(immediateHardCut).toHaveBeenCalledTimes(1);
    expect(inner.cleared).toBe(1);
  });

  it('fails open without throwing when binary IPC calls reject', async () => {
    const beginReply = vi.fn(async () => {
      throw new Error('sidecar down');
    });
    const pushSpeechPcm = vi.fn(async () => {
      throw new Error('broken pipe');
    });
    const immediateHardCut = vi.fn(async () => {
      throw new Error('closed');
    });
    mockGetBinaryClient.mockReturnValue({
      beginReply,
      pushSpeechPcm,
      immediateHardCut,
    } as unknown as BinaryMediaPlaneClient);

    const inner = new StubAudioOutput();
    const mixer = new DuplexMixerOutput(inner, makePlane(), null, 'test-bin-session');

    await expect(mixer.captureFrame(makeFrame())).resolves.toBeUndefined();
    expect(() => mixer.clearBuffer({})).not.toThrow();
    expect(inner.captured).toHaveLength(1);
    expect(inner.cleared).toBe(1);
  });
});
