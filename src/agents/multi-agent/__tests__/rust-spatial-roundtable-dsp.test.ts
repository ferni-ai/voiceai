import { initializeLogger, voice } from '@livekit/agents';
import { AudioFrame } from '@livekit/rtc-node';
import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  applyLivingOutputOverlaysInPlace,
  clearLivingDspState,
  setSessionSpatialPose,
} from '../duplex-living-dsp.js';
import { DuplexMixerOutput } from '../duplex-mixer-output.js';
import {
  cleanupSessionFrontierRuntime,
  maybeStartSessionMediaPlane,
} from '../frontier-voice-runtime.js';
import { createHumanAudioPlane } from '../human-audio-plane.js';
import { BinaryMediaPlaneClient } from '../rust-media-plane-binary.js';
import {
  createSpatialRoundtableMixer,
  rustSpatialRoundtableDspOn,
  seatAzimuthForPersona,
  spatializeRoundtableFrame,
} from '../spatial-roundtable-audio.js';

function makeSineMono(samples: number): Int16Array {
  const mono = new Int16Array(samples);
  for (let i = 0; i < samples; i++) {
    mono[i] = Math.round(Math.sin(i * 0.12) * 14_000);
  }
  return mono;
}

describe('rust-spatial-roundtable-dsp', () => {
  it('stays off by default and uses the local Woodworth fallback without calling Rust', async () => {
    expect(rustSpatialRoundtableDspOn({})).toBe(false);
    expect(rustSpatialRoundtableDspOn({ RUST_SPATIAL_ROUNDTABLE_DSP: 'off' })).toBe(false);

    const renderSpatialStereo = vi.fn();
    const fallback = createSpatialRoundtableMixer(24_000);
    const mono = makeSineMono(480);

    const result = await spatializeRoundtableFrame({
      mono,
      azimuthDeg: 42,
      headYawDeg: 0,
      rustClient: { renderSpatialStereo },
      fallback,
      env: {},
    });

    expect(result.engine).toBe('js');
    expect(result.stereo.length).toBe(960);
    expect(renderSpatialStereo).not.toHaveBeenCalled();
  });

  it('offloads mono-to-stereo spatialization to Rust OP_SPATIAL_RENDER when enabled', async () => {
    const mono = makeSineMono(480);
    const reference = createSpatialRoundtableMixer(24_000).processMonoToStereo(mono, 42, 0);
    const renderSpatialStereo = vi.fn(async () => reference);
    const fallback = createSpatialRoundtableMixer(24_000);

    const result = await spatializeRoundtableFrame({
      mono,
      azimuthDeg: 42,
      headYawDeg: 0,
      rustClient: { renderSpatialStereo },
      fallback,
      env: { RUST_SPATIAL_ROUNDTABLE_DSP: 'on' },
    });

    expect(result.engine).toBe('rust');
    expect(renderSpatialStereo).toHaveBeenCalledWith(mono, 42, 0);
    expect(result.stereo).toBe(reference);
  });

  it('fails open to the local Woodworth mixer if the Rust sidecar rejects', async () => {
    const mono = makeSineMono(480);
    const renderSpatialStereo = vi.fn(async () => {
      throw new Error('sidecar unavailable');
    });
    const fallback = createSpatialRoundtableMixer(24_000);

    const result = await spatializeRoundtableFrame({
      mono,
      azimuthDeg: -26,
      headYawDeg: 0,
      rustClient: { renderSpatialStereo },
      fallback,
      env: { RUST_SPATIAL_ROUNDTABLE_DSP: 'on' },
    });

    expect(result.engine).toBe('js');
    expect(result.stereo.length).toBe(960);
  });
});

const FRAME = 480;
const SEAT = 'jordan-taylor';

/** Frame `f` of the integer test signal shared with `spatial-js-reference.json`. */
function referenceMono(f: number): Int16Array {
  const mono = new Int16Array(FRAME);
  for (let i = 0; i < FRAME; i++) mono[i] = (((f * FRAME + i) * 997) % 28_001) - 14_000;
  return mono;
}

/** Interleave a mono frame into equal L/R, so the pan path's downmix recovers it exactly. */
function dualMono(mono: Int16Array): Int16Array {
  const pcm = new Int16Array(mono.length * 2);
  mono.forEach((s, i) => {
    pcm[i * 2] = s;
    pcm[i * 2 + 1] = s;
  });
  return pcm;
}

/** What the fake sidecar returns for `mono`: L = mono, R = -mono, unlike anything the JS mixer makes. */
function sidecarRender(mono: Int16Array): Int16Array {
  const out = new Int16Array(mono.length * 2);
  mono.forEach((s, i) => {
    out[i * 2] = s;
    out[i * 2 + 1] = -s;
  });
  return out;
}

function fakeSidecar(render: (mono: Int16Array) => Promise<Int16Array>) {
  const client = { renderSpatialStereo: vi.fn(render), close: vi.fn() };
  vi.spyOn(BinaryMediaPlaneClient, 'spawnBinaryStdio').mockResolvedValue({
    client: client as unknown as BinaryMediaPlaneClient,
    sampleRate: 24_000,
    channels: 1,
  });
  return client;
}

async function startSidecar(sessionId: string): Promise<void> {
  await maybeStartSessionMediaPlane(sessionId, {
    RUST_MEDIA_PLANE: 'on',
    RUST_MEDIA_PLANE_BINARY: 'on',
    RUST_MEDIA_PLANE_BIN: process.execPath,
  });
  setSessionSpatialPose(sessionId, SEAT, 0);
}

async function pan(pcm: Int16Array, sessionId: string): Promise<Int16Array> {
  await applyLivingOutputOverlaysInPlace(pcm, 2, sessionId);
  return pcm;
}

describe('rust spatial roundtable on the live output path', () => {
  const sessionId = 'rust-spatial-live';
  beforeAll(() => {
    initializeLogger({ pretty: false, level: 'error' });
  });
  afterEach(() => {
    cleanupSessionFrontierRuntime(sessionId);
    clearLivingDspState(sessionId);
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  function flagsOn(): void {
    vi.stubEnv('SPATIAL_ROUNDTABLE_AUDIO', 'on');
    vi.stubEnv('RUST_SPATIAL_ROUNDTABLE_DSP', 'on');
  }

  it("renders through the session's sidecar once it starts, and stops after cleanup", async () => {
    flagsOn();
    const sidecar = fakeSidecar(async (mono) => sidecarRender(mono));
    await startSidecar(sessionId);

    const mono = referenceMono(0);
    expect(await pan(dualMono(mono), sessionId)).toEqual(sidecarRender(mono));
    expect(sidecar.renderSpatialStereo).toHaveBeenCalledWith(mono, seatAzimuthForPersona(SEAT), 0);

    cleanupSessionFrontierRuntime(sessionId);
    expect(sidecar.close).toHaveBeenCalledTimes(1);
    expect(applyLivingOutputOverlaysInPlace(dualMono(mono), 2, sessionId)).toBeUndefined();
    expect(sidecar.renderSpatialStereo).toHaveBeenCalledTimes(1);
  });

  it('plays each frame from its own render, and a late render falls back to JS for good', async () => {
    flagsOn();
    let hang = false;
    const sidecar = fakeSidecar((mono) =>
      hang
        ? new Promise<Int16Array>(() => {
            // A hung sidecar: this render never settles.
          })
        : Promise.resolve(sidecarRender(mono))
    );
    await startSidecar(sessionId);
    const az = seatAzimuthForPersona(SEAT);

    for (let f = 0; f < 3; f++) {
      // eslint-disable-next-line no-await-in-loop -- frames play in order
      expect(await pan(dualMono(referenceMono(f)), sessionId)).toEqual(
        sidecarRender(referenceMono(f))
      );
    }

    hang = true;
    const reference = createSpatialRoundtableMixer(24_000);
    expect(await pan(dualMono(referenceMono(3)), sessionId)).toEqual(
      reference.processMonoToStereo(referenceMono(3), az, 0)
    );
    expect(sidecar.renderSpatialStereo).toHaveBeenCalledTimes(4);

    hang = false;
    expect(await pan(dualMono(referenceMono(4)), sessionId)).toEqual(
      reference.processMonoToStereo(referenceMono(4), az, 0)
    );
    expect(sidecar.renderSpatialStereo).toHaveBeenCalledTimes(4);
  });

  it.each([
    ['throws', () => Promise.reject(new Error('sidecar unavailable'))],
    ['returns the wrong length', () => Promise.resolve(new Int16Array(FRAME))],
  ])('feeds the JS mixer once per frame when the sidecar %s', async (_label, render) => {
    flagsOn();
    fakeSidecar(render);
    await startSidecar(sessionId);
    const az = seatAzimuthForPersona(SEAT);
    const reference = createSpatialRoundtableMixer(24_000);
    for (let f = 0; f < 3; f++) {
      // eslint-disable-next-line no-await-in-loop -- frames play in order
      expect(await pan(dualMono(referenceMono(f)), sessionId)).toEqual(
        reference.processMonoToStereo(referenceMono(f), az, 0)
      );
    }
  });

  it('drops a frame whose render outlives a cut, and plays it when nothing cut', async () => {
    flagsOn();
    vi.stubEnv('DUPLEX_AUDIO_MIXER', 'on');
    const pending: Array<() => void> = [];
    fakeSidecar(
      (mono) =>
        new Promise((resolve) => {
          pending.push(() => resolve(sidecarRender(mono)));
        })
    );
    await startSidecar(sessionId);

    class CaptureAudioOutput extends voice.AudioOutput {
      frames: AudioFrame[] = [];
      constructor() {
        super(24_000, undefined, { pause: true });
      }
      async captureFrame(frame: AudioFrame): Promise<void> {
        this.frames.push(frame);
      }
      flush(): void {
        // no-op
      }
      clearBuffer(): void {
        // no-op
      }
    }
    const inner = new CaptureAudioOutput();
    const plane = createHumanAudioPlane({ env: { DUPLEX_AUDIO_MIXER: 'on' }, sessionId });
    if (!plane) throw new Error('expected HumanAudioPlane');
    const mixer = new DuplexMixerOutput(inner, plane, null, sessionId);
    const frameOf = (f: number) => new AudioFrame(dualMono(referenceMono(f)), 24_000, 2, FRAME);
    const renderRequested = async () => {
      for (let tick = 0; tick < 50 && pending.length === 0; tick++) {
        // eslint-disable-next-line no-await-in-loop -- wait for the sidecar request
        await new Promise((r) => {
          setTimeout(r, 0);
        });
      }
      expect(pending).toHaveLength(1);
    };

    const played = mixer.captureFrame(frameOf(0));
    await renderRequested();
    pending.shift()?.();
    await played;
    expect(inner.frames).toHaveLength(1);

    const cut = mixer.captureFrame(frameOf(1));
    await renderRequested();
    mixer.clearBuffer();
    pending.shift()?.();
    await cut;
    expect(inner.frames).toHaveLength(1);
  });
});

describe('spatial-js-reference.json', () => {
  it('holds what the JS mixer renders, so the Rust row checks the same numbers', () => {
    const reference = JSON.parse(
      readFileSync(
        new URL('../../../../apps/rust-media-plane/spatial-js-reference.json', import.meta.url),
        'utf8'
      )
    ) as {
      sampleRate: number;
      frameSamples: number;
      cases: Array<{ azimuthDeg: number; headYawDeg: number; frames: number; fnv1a64: string }>;
    };
    expect(reference.frameSamples).toBe(FRAME);
    expect(reference.cases.length).toBeGreaterThanOrEqual(6);
    for (const c of reference.cases) {
      const mixer = createSpatialRoundtableMixer(reference.sampleRate);
      let hash = 0xcbf29ce484222325n;
      for (let f = 0; f < c.frames; f++) {
        for (const s of mixer.processMonoToStereo(referenceMono(f), c.azimuthDeg, c.headYawDeg)) {
          const u = s & 0xffff;
          for (const b of [u & 0xff, u >> 8]) {
            hash = ((hash ^ BigInt(b)) * 0x100000001b3n) & 0xffffffffffffffffn;
          }
        }
      }
      expect(hash.toString(16).padStart(16, '0')).toBe(c.fnv1a64);
    }
  });
});
