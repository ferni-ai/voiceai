import { AudioFrame } from '@livekit/rtc-node';
import { describe, expect, it, vi } from 'vitest';
import { createHumanAudioPlane } from '../human-audio-plane.js';
import {
  createRustDirectMicLoop,
  rustDirectWebRtcMicLoopOn,
} from '../rust-direct-webrtc-mic-loop.js';

function makeMicFrame(samples = 320): AudioFrame {
  const data = new Int16Array(samples);
  data.fill(2048);
  return new AudioFrame(data, 16_000, 1, samples);
}

describe('rust-direct-webrtc-mic-loop', () => {
  it('stays off by default and performs zero IPC calls when disabled', () => {
    expect(rustDirectWebRtcMicLoopOn({})).toBe(false);
    const pushMicPcm = vi.fn(async () => ({
      shouldYield: true,
      burstCount: 1,
      totalVoicedMs: 220,
      rmsDb: -18,
    }));
    const onRustHardCut = vi.fn();
    const loop = createRustDirectMicLoop({
      client: { pushMicPcm },
      onRustHardCut,
      env: { RUST_DIRECT_WEBRTC_MIC_LOOP: 'off' },
    });
    expect(loop.isActive()).toBe(false);
    loop.forwardMicPcm(new Int16Array(320), true);
    expect(pushMicPcm).not.toHaveBeenCalled();
    expect(onRustHardCut).not.toHaveBeenCalled();
  });

  it('forwards mic PCM with autoCut=true and triggers onRustHardCut on Rust yield', async () => {
    const pushMicPcm = vi.fn(async () => ({
      shouldYield: true,
      burstCount: 1,
      totalVoicedMs: 220,
      rmsDb: -16,
    }));
    const onRustHardCut = vi.fn();
    const plane = createHumanAudioPlane({
      env: { RUST_DIRECT_WEBRTC_MIC_LOOP: 'on' },
      binaryMediaPlaneClient: { pushMicPcm },
      onRustHardCut,
    });
    expect(plane).not.toBeNull();
    plane?.ingestMicFrame(makeMicFrame(), 1000, 0.9);
    await Promise.resolve();
    await Promise.resolve();

    expect(pushMicPcm).toHaveBeenCalledTimes(1);
    expect(pushMicPcm).toHaveBeenCalledWith(expect.any(Int16Array), true, true);
    expect(onRustHardCut).toHaveBeenCalledTimes(1);
  });

  it('drops stale frames while IPC is in flight and fails open on rejection', async () => {
    let rejectFirst: ((err: Error) => void) | undefined;
    const pushMicPcm = vi.fn(
      () =>
        new Promise<{
          shouldYield: boolean;
          burstCount: number;
          totalVoicedMs: number;
          rmsDb: number;
        }>((_resolve, reject) => {
          rejectFirst = reject;
        })
    );
    const loop = createRustDirectMicLoop({
      client: { pushMicPcm },
      env: { RUST_DIRECT_WEBRTC_MIC_LOOP: 'on' },
    });

    loop.forwardMicPcm(new Int16Array(320), true);
    loop.forwardMicPcm(new Int16Array(320), true);
    expect(pushMicPcm).toHaveBeenCalledTimes(1);

    rejectFirst?.(new Error('sidecar closed'));
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });

    loop.forwardMicPcm(new Int16Array(320), false);
    expect(pushMicPcm).toHaveBeenCalledTimes(2);
  });
});
