import { describe, expect, it } from 'vitest';

import type { PlayfulGateSnapshot } from '../../../../utils/playful-gate.js';
import { WhisperProximityEq, shouldApplyWhisperProximityEq } from '../whisper-proximity-eq.js';

const OPEN_GATE: PlayfulGateSnapshot = {
  state: 'none',
  sessionPlayfulness: 'lively',
};

function makeSine(
  freqHz: number,
  sampleRate: number,
  samples: number,
  amplitude = 16000
): Int16Array {
  const out = new Int16Array(samples);
  for (let i = 0; i < samples; i++) {
    out[i] = Math.round(amplitude * Math.sin((2 * Math.PI * freqHz * i) / sampleRate));
  }
  return out;
}

function rms(pcm: Int16Array, skip = 0): number {
  let sum = 0;
  const count = Math.max(1, pcm.length - skip);
  for (let i = skip; i < pcm.length; i++) sum += pcm[i] * pcm[i];
  return Math.sqrt(sum / count);
}

describe('shouldApplyWhisperProximityEq', () => {
  it('stays off by default (EXPRESSIVE_REGISTERS=off parity)', () => {
    expect(
      shouldApplyWhisperProximityEq({
        register: 'conspiratorial_whisper',
        playfulGate: OPEN_GATE,
        env: {},
      })
    ).toBe(false);
    expect(
      shouldApplyWhisperProximityEq({
        register: 'conspiratorial_whisper',
        playfulGate: OPEN_GATE,
        env: { EXPRESSIVE_REGISTERS: 'off' },
      })
    ).toBe(false);
  });

  it('requires register === conspiratorial_whisper when flag is on', () => {
    const env = { EXPRESSIVE_REGISTERS: 'on' };
    expect(
      shouldApplyWhisperProximityEq({
        register: 'conspiratorial_whisper',
        playfulGate: OPEN_GATE,
        env,
      })
    ).toBe(true);
    expect(
      shouldApplyWhisperProximityEq({ register: 'whisper', playfulGate: OPEN_GATE, env })
    ).toBe(false);
    expect(
      shouldApplyWhisperProximityEq({ register: undefined, playfulGate: OPEN_GATE, env })
    ).toBe(false);
  });

  it('Adversarial 1 (Heavy/Crisis Suppression): fails closed when quirksAllowed rejects', () => {
    const env = { EXPRESSIVE_REGISTERS: 'on' };
    const blocked: ReadonlyArray<PlayfulGateSnapshot | null | undefined> = [
      undefined,
      null,
      { state: 'watch', sessionPlayfulness: 'unfiltered' },
      { state: 'elevated', sessionPlayfulness: 'unfiltered' },
      { state: 'acute', sessionPlayfulness: 'unfiltered' },
      { state: 'none', heavyCallSticky: true, sessionPlayfulness: 'unfiltered' },
      { state: 'none', suppressPlayfulSounds: true, sessionPlayfulness: 'lively' },
      { state: 'none', suppressCelebrations: true, sessionPlayfulness: 'lively' },
      { state: 'none', sessionPlayfulness: 'quiet' },
    ];
    for (const playfulGate of blocked) {
      expect(
        shouldApplyWhisperProximityEq({
          register: 'conspiratorial_whisper',
          playfulGate,
          env,
        })
      ).toBe(false);
    }
  });
});

describe('WhisperProximityEq DSP & Adversarial 2 (PCM Stability & Headroom)', () => {
  it('boosts low-end proximity warmth (~120-180 Hz) and rolls off presence/highs (~3.5-6 kHz)', () => {
    const sr = 24_000;
    const n = 4800; // 200 ms steady state
    const lowIn = makeSine(120, sr, n, 8000);
    const highIn = makeSine(5000, sr, n, 8000);

    const lowOut = new WhisperProximityEq(sr).processPcm16(lowIn);
    const highOut = new WhisperProximityEq(sr).processPcm16(highIn);

    const lowGainDb = 20 * Math.log10(rms(lowOut, 1200) / rms(lowIn, 1200));
    const highGainDb = 20 * Math.log10(rms(highOut, 1200) / rms(highIn, 1200));

    expect(lowGainDb).toBeGreaterThan(1.5);
    expect(lowGainDb).toBeLessThan(3.2);
    expect(highGainDb).toBeLessThan(-1.5);
    expect(highGainDb).toBeGreaterThan(-3.5);
  });

  it('produces exact silence with zero DC offset or NaN on all-zero input', () => {
    const eq = new WhisperProximityEq(24_000);
    const out = eq.processPcm16(new Int16Array(960));
    expect(out.length).toBe(960);
    for (const s of out) {
      expect(Number.isFinite(s)).toBe(true);
      expect(s).toBe(0);
    }
  });

  it('handles unit impulse without NaN/Inf or int16 wraparound', () => {
    const eq = new WhisperProximityEq(24_000);
    const impulse = new Int16Array(480);
    impulse[0] = 32767;
    const out = eq.processPcm16(impulse);
    expect(out[0]).toBeGreaterThan(0);
    for (const s of out) {
      expect(Number.isFinite(s)).toBe(true);
      expect(s).toBeGreaterThanOrEqual(-32768);
      expect(s).toBeLessThanOrEqual(32767);
    }
    // Tail decays cleanly toward zero
    expect(Math.abs(out[out.length - 1])).toBeLessThan(20);
  });

  it('prevents int16 wraparound and NaN on full-scale ±32767 sine waves across sample rates', () => {
    for (const sr of [8_000, 16_000, 24_000, 48_000]) {
      for (const freq of [100, 180, 1000, 3500]) {
        if (freq >= sr * 0.45) continue;
        const eq = new WhisperProximityEq(sr);
        const input = makeSine(freq, sr, 960, 32767);
        const out = eq.processPcm16(input);
        expect(out.length).toBe(input.length);
        let maxAbs = 0;
        for (const s of out) {
          expect(Number.isFinite(s)).toBe(true);
          expect(s).toBeGreaterThanOrEqual(-32768);
          expect(s).toBeLessThanOrEqual(32767);
          maxAbs = Math.max(maxAbs, Math.abs(s));
        }
        // Soft-clipping keeps peak strictly below wraparound boundary
        expect(maxAbs).toBeGreaterThan(10_000);
        expect(maxAbs).toBeLessThanOrEqual(32113);
      }
    }
  });

  it('handles empty, odd, and short frames plus invalid sample rates and non-finite samples', () => {
    const eq = new WhisperProximityEq(Number.NaN);
    expect(eq.sampleRate).toBe(24_000);
    expect(eq.processPcm16(new Int16Array(0)).length).toBe(0);
    for (const len of [1, 3, 7, 15]) {
      const frame = new Int16Array(len).fill(12345);
      const out = eq.processPcm16(frame);
      expect(out.length).toBe(len);
      for (const s of out) expect(Number.isFinite(s)).toBe(true);
    }
    // Warmed filter treats non-finite inputs as 0 without poisoning filter state
    expect(Number.isFinite(eq.processSample(Number.NaN))).toBe(true);
    expect(Number.isFinite(eq.processSample(Number.POSITIVE_INFINITY))).toBe(true);
    eq.reset();
    expect(eq.processSample(Number.NaN)).toBe(0);
    expect(eq.processSample(Number.POSITIVE_INFINITY)).toBe(0);
    expect(eq.processSample(Number.NEGATIVE_INFINITY)).toBe(0);
    expect(eq.processSample(0)).toBe(0);
  });

  it('maintains independent per-instance state (zero module-level mutable state)', () => {
    const eqA = new WhisperProximityEq(24_000);
    const eqB = new WhisperProximityEq(24_000);
    const frame = makeSine(180, 24_000, 480, 12000);
    const outA = eqA.processPcm16(frame);
    // Running eqA again advances its filter state without affecting a fresh eqB
    eqA.processPcm16(frame);
    const outB = eqB.processPcm16(frame);
    expect(Array.from(outB)).toEqual(Array.from(outA));
  });

  it('computes a 20 ms frame (480 samples @ 24 kHz) in well under 0.5 ms', () => {
    const eq = new WhisperProximityEq(24_000);
    const frame = makeSine(220, 24_000, 480, 16000);
    // Warm up JIT
    for (let i = 0; i < 20; i++) eq.processPcm16(frame);
    const frames = 200;
    const start = performance.now();
    for (let i = 0; i < frames; i++) eq.processPcm16(frame);
    const avgMs = (performance.now() - start) / frames;
    expect(avgMs).toBeLessThan(0.5);
  });
});
