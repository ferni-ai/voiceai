import { describe, expect, it } from 'vitest';
import { cosineSimilarity } from '../vector-similarity.js';
import { cosineSimilarity as fromAccelerator } from '../../vectors/rust-accelerator/similarity.js';

describe('cosineSimilarity', () => {
  it('scores same direction 1, opposite -1, orthogonal 0', () => {
    expect(cosineSimilarity([1, 2, 3], [2, 4, 6])).toBeCloseTo(1, 12);
    expect(cosineSimilarity([1, 0], [-3, 0])).toBeCloseTo(-1, 12);
    expect(cosineSimilarity([1, 0], [0, 5])).toBe(0);
  });

  it('takes Float32Array and readonly arrays alike', () => {
    const readonlyVec: readonly number[] = [0.6, 0.8];
    expect(cosineSimilarity(new Float32Array([0.6, 0.8]), readonlyVec)).toBeCloseTo(1, 6);
  });

  it('gives 0 for different lengths, empty vectors and a zero vector', () => {
    expect(cosineSimilarity([1, 2], [1, 2, 3])).toBe(0);
    expect(cosineSimilarity([], [])).toBe(0);
    expect(cosineSimilarity([0, 0], [1, 1])).toBe(0);
  });

  it('scores very large and very small vectors by direction alone', () => {
    expect(cosineSimilarity([1e100, 2e100], [2e100, 4e100])).toBeCloseTo(1, 12);
    expect(cosineSimilarity([1e-100, 2e-100], [2e-100, 4e-100])).toBeCloseTo(1, 12);
  });

  it('gives 0, not NaN, when a value is NaN or infinite', () => {
    expect(cosineSimilarity([1, Number.NaN], [1, 1])).toBe(0);
    expect(cosineSimilarity([Number.POSITIVE_INFINITY, 1], [1, 1])).toBe(0);
    expect(cosineSimilarity([1, 1], [Number.NEGATIVE_INFINITY, 2])).toBe(0);
  });

  it('is the same function the accelerator exports', () => {
    expect(fromAccelerator).toBe(cosineSimilarity);
  });
});
