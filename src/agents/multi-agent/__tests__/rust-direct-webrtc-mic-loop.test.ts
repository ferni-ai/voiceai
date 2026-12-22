import { AudioFrame } from '@livekit/rtc-node';
import { afterEach, describe, expect, it, vi } from 'vitest';

// The real sidecar is a native binary; only its spawn is replaced, so the session's
// start path (maybeStartSessionMediaPlane) and the plane wiring in session-gate run as in a call.
const sidecar = vi.hoisted(() => ({
  pushMicPcm: vi.fn(async () => ({
    shouldYield: true,
    burstCount: 1,
    totalVoicedMs: 240,
    rmsDb: -16,
  })),
  close: vi.fn(),
}));
vi.mock('../rust-media-plane-binary.js', () => ({
  BinaryMediaPlaneClient: {
    spawnBinaryStdio: vi.fn(async () => ({ client: sidecar })),
  },
}));

import type { LiveCallBehaviorsInput } from '../live-call-behaviors.js';
import { createHumanAudioPlane } from '../human-audio-plane.js';
import { BinaryMediaPlaneClient } from '../rust-media-plane-binary.js';
import {
  createRustDirectMicLoop,
  rustDirectWebRtcMicLoopOn,
} from '../rust-direct-webrtc-mic-loop.js';
import { installSelfVoiceGate, micFrameTap } from '../self-voice-gate/session-gate.js';

function makeMicFrame(samples = 320): AudioFrame {
  const data = new Int16Array(samples);
  data.fill(2048);
  return new AudioFrame(data, 16_000, 1, samples);
}

const settle = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });

function yieldingClient() {
  return {
    pushMicPcm: vi.fn(async () => ({
      shouldYield: true,
      burstCount: 1,
      totalVoicedMs: 220,
      rmsDb: -16,
    })),
  };
}

const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  vi.clearAllMocks();
});

/** A call as session-gate sees it, with the self-voice gate installed for real. */
function installCall(sessionId: string, env: Record<string, string>) {
  const session = { output: { audio: undefined } };
  const input = {
    session,
    sessionWithEvents: { on: vi.fn() },
    sessionEventHandlers: [],
    cleanupFunctions: [] as Array<() => void>,
    sessionId,
    userId: undefined,
  } as unknown as LiveCallBehaviorsInput;
  installSelfVoiceGate(input, env);
  cleanups.push(() => {
    for (const fn of input.cleanupFunctions) fn();
  });
  return session;
}

const SIDECAR_ENV = {
  RUST_MEDIA_PLANE: 'on',
  RUST_MEDIA_PLANE_BINARY: 'on',
  RUST_MEDIA_PLANE_BIN: process.execPath,
};

describe('rust-direct-webrtc-mic-loop', () => {
  it('stays off by default and performs zero IPC calls when disabled', () => {
    expect(rustDirectWebRtcMicLoopOn({})).toBe(false);
    const client = yieldingClient();
    const loop = createRustDirectMicLoop({
      getClient: () => client,
      env: { RUST_DIRECT_WEBRTC_MIC_LOOP: 'off' },
    });
    expect(loop.isActive()).toBe(false);
    loop.forwardMicPcm(new Int16Array(320), true);
    expect(client.pushMicPcm).not.toHaveBeenCalled();
  });

  it.each([
    ['on', 3],
    ['off', 0],
  ] as const)(
    'never asks Rust to cut: every push sends autoCut=false (flag %s, %i pushes)',
    async (flag, pushes) => {
      const client = yieldingClient();
      // One loop per frame, so no frame is dropped as in flight behind another.
      for (const agentSpeaking of [true, false, true]) {
        createRustDirectMicLoop({
          getClient: () => client,
          env: { RUST_DIRECT_WEBRTC_MIC_LOOP: flag },
        }).forwardMicPcm(new Int16Array(320), agentSpeaking);
      }
      await settle();

      expect(client.pushMicPcm).toHaveBeenCalledTimes(pushes);
      for (const call of client.pushMicPcm.mock.calls as unknown[][]) {
        expect(call[2]).toBe(false);
      }
    }
  );

  it('a Rust yield report changes no mixer state: cutting stays in Node', async () => {
    const client = yieldingClient();
    const plane = createHumanAudioPlane({
      env: { RUST_DIRECT_WEBRTC_MIC_LOOP: 'on', DUPLEX_AUDIO_MIXER: 'on' },
      getBinaryMediaPlaneClient: () => client,
    });
    const mixer = plane?.mixer;
    if (!plane || !mixer) throw new Error('plane with mixer expected (DUPLEX_AUDIO_MIXER on)');
    const setOverlapState = vi.spyOn(mixer, 'setOverlapState');
    plane.ingestMicFrame(makeMicFrame(), 1000, 0.9);
    await settle();

    expect(client.pushMicPcm).toHaveBeenCalledTimes(1);
    expect(client.pushMicPcm).toHaveBeenCalledWith(expect.any(Int16Array), true, false);
    await expect(client.pushMicPcm.mock.results[0]?.value).resolves.toMatchObject({
      shouldYield: true,
    });
    expect(setOverlapState).not.toHaveBeenCalledWith('confirmed_interrupt');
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
      getClient: () => ({ pushMicPcm }),
      env: { RUST_DIRECT_WEBRTC_MIC_LOOP: 'on' },
    });

    loop.forwardMicPcm(new Int16Array(320), true);
    loop.forwardMicPcm(new Int16Array(320), true);
    expect(pushMicPcm).toHaveBeenCalledTimes(1);

    rejectFirst?.(new Error('sidecar closed'));
    await settle();

    loop.forwardMicPcm(new Int16Array(320), false);
    expect(pushMicPcm).toHaveBeenCalledTimes(2);
  });

  it('on a call: mic frames reach the session sidecar once it starts, report only', async () => {
    const session = installCall('call-loop-on', {
      ...SIDECAR_ENV,
      RUST_DIRECT_WEBRTC_MIC_LOOP: 'on',
    });
    // The sidecar starts asynchronously after the plane is built.
    await settle();
    expect(BinaryMediaPlaneClient.spawnBinaryStdio).toHaveBeenCalledTimes(1);
    expect(sidecar.pushMicPcm).not.toHaveBeenCalled();

    micFrameTap(session, makeMicFrame(), null);
    await settle();

    expect(sidecar.pushMicPcm).toHaveBeenCalledTimes(1);
    expect(sidecar.pushMicPcm).toHaveBeenCalledWith(
      expect.any(Int16Array),
      expect.any(Boolean),
      false
    );
  });

  it('on a call with the flag off: the sidecar runs but no mic frame is sent', async () => {
    const session = installCall('call-loop-off', {
      ...SIDECAR_ENV,
      RUST_DIRECT_WEBRTC_MIC_LOOP: 'off',
      // Another plane flag, so the plane exists and frames do flow through it.
      DUPLEX_AUDIO_MIXER: 'on',
    });
    await settle();
    expect(BinaryMediaPlaneClient.spawnBinaryStdio).toHaveBeenCalledTimes(1);

    micFrameTap(session, makeMicFrame(), null);
    await settle();

    expect(sidecar.pushMicPcm).not.toHaveBeenCalled();
  });
});
