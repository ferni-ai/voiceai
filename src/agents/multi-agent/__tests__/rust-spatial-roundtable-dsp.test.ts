import { describe, expect, it, vi } from 'vitest';
import {
  createSpatialRoundtableMixer,
  rustSpatialRoundtableDspOn,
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
