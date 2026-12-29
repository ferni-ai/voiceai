// Unit tests for objective PCM clarity analyzer and deterministic canary fixtures.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { analyzePcmClarity, evaluateAudioClarity, isVoicedFrame } from '../audio-clarity.mjs';
import {
  FIXTURE_SAMPLE_RATE,
  FIXTURE_SPECS,
  RECORDED_FIXTURES,
  MAX_FIXTURE_BYTES,
  sha256Hex,
  synthesizeUtterance,
  verifyFixtureManifest,
} from '../fixtures/generate-fixtures.mjs';
import { loadCanaryTargets } from '../run-canary.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = join(HERE, '../fixtures');

function synthTonePcm({
  sampleRate = 24000,
  durationMs = 600,
  amplitude = 8000,
  freqHz = 220,
  dcOffset = 0,
} = {}) {
  const count = Math.round((sampleRate * durationMs) / 1000);
  const out = new Int16Array(count);
  for (let i = 0; i < count; i += 1) {
    const val = dcOffset + amplitude * Math.sin((2 * Math.PI * freqHz * i) / sampleRate);
    out[i] = Math.max(-32768, Math.min(32767, Math.round(val)));
  }
  return out;
}

describe('voice-canary fixtures & manifest', () => {
  it('commits deterministic <=150KB 48kHz s16le fixtures matching SHA-256 manifest', () => {
    const verified = verifyFixtureManifest(FIXTURES_DIR);
    expect(verified.ok).toBe(true);
    expect(verified.errors).toEqual([]);
    expect(verified.manifest.sampleRate).toBe(FIXTURE_SAMPLE_RATE);
    expect(verified.manifest.channels).toBe(1);
    expect(verified.manifest.encoding).toBe('s16le');

    for (const spec of FIXTURE_SPECS) {
      const loaded = verified.fixtures[spec.role];
      expect(loaded).toBeDefined();
      expect(loaded.bytes).toBeLessThanOrEqual(MAX_FIXTURE_BYTES);
      const regenerated = synthesizeUtterance(spec);
      expect(loaded.buffer.equals(regenerated)).toBe(true);
    }
  });

  it('turn 1 is a recorded spoken line, not a procedural buzz the STT cannot transcribe', () => {
    const verified = verifyFixtureManifest(FIXTURES_DIR);
    const recorded = RECORDED_FIXTURES.find((r) => r.role === 'turn1');
    expect(recorded?.text).toMatch(/\w+ \w+/);
    expect(FIXTURE_SPECS.some((spec) => spec.role === 'turn1')).toBe(false);
    // The vowel buzz committed until 2026-12-29, which dev's agent never answered.
    expect(verified.fixtures.turn1.sha256).not.toBe(
      '7aa37e686bb6bce2ded2b6a374a4af79972e72152d085c09f28fdad75d9923bd'
    );
    expect(verified.fixtures.turn1.bytes).toBeLessThanOrEqual(MAX_FIXTURE_BYTES);
  });

  it('produces fixtures that pass all objective audio-clarity thresholds', () => {
    const targets = loadCanaryTargets();
    const verified = verifyFixtureManifest(FIXTURES_DIR);
    for (const role of ['turn1', 'barge_in']) {
      const metrics = analyzePcmClarity(verified.fixtures[role].buffer, {
        sampleRate: FIXTURE_SAMPLE_RATE,
      });
      const verdict = evaluateAudioClarity(metrics, targets);
      expect(verdict.ok).toBe(true);
      expect(verdict.codes).toEqual([]);
      expect(metrics.rmsDbfs).toBeGreaterThan(targets.minOutputRmsDbfs);
      expect(metrics.clippingRatio).toBe(0);
      expect(metrics.voicedRatio).toBeGreaterThanOrEqual(targets.minVoicedRatio);
      expect(metrics.dcOffset).toBeLessThan(0.01);
    }
  });

  it('rejects a corrupted SHA-256 checksum in verifyFixtureManifest()', () => {
    const dir = mkdtempSync(join(tmpdir(), 'canary-manifest-bad-sha-'));
    try {
      const turn1Buf = Buffer.alloc(100);
      const bargeBuf = Buffer.alloc(100);
      writeFileSync(join(dir, 'turn1-ping.pcm'), turn1Buf);
      writeFileSync(join(dir, 'barge-in-interrupt.pcm'), bargeBuf);
      writeFileSync(
        join(dir, 'manifest.json'),
        JSON.stringify({
          fixtures: [
            { file: 'turn1-ping.pcm', role: 'turn1', bytes: 100, sha256: 'deadbeef' },
            {
              file: 'barge-in-interrupt.pcm',
              role: 'barge_in',
              bytes: 100,
              sha256: sha256Hex(bargeBuf),
            },
          ],
        })
      );
      const verified = verifyFixtureManifest(dir);
      expect(verified.ok).toBe(false);
      expect(verified.errors).toContain('FIXTURE_CHECKSUM_MISMATCH:turn1-ping.pcm');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('audio-clarity analyzer', () => {
  const targets = loadCanaryTargets();

  it('passes clean speech-level PCM with leading/trailing silence (no false dropout)', () => {
    const leadSilence = new Int16Array(24000 * 0.1); // 100 ms
    const speech = synthTonePcm({ durationMs: 600, amplitude: 9000 });
    const trailSilence = new Int16Array(24000 * 0.1); // 100 ms
    const pcm = new Int16Array(leadSilence.length + speech.length + trailSilence.length);
    pcm.set(leadSilence, 0);
    pcm.set(speech, leadSilence.length);
    pcm.set(trailSilence, leadSilence.length + speech.length);

    const metrics = analyzePcmClarity(pcm, { sampleRate: 24000 });
    const verdict = evaluateAudioClarity(metrics, targets);
    expect(verdict.ok).toBe(true);
    expect(metrics.maxDropoutStreakFrames).toBe(0);
    expect(metrics.clippingRatio).toBe(0);
    expect(metrics.voicedRatio).toBeGreaterThanOrEqual(0.7);
  });

  it('M1: fails SILENT_OUTPUT on all-zero silent PCM', () => {
    const silent = new Int16Array(24000); // 1 s silence
    const metrics = analyzePcmClarity(silent, { sampleRate: 24000 });
    const verdict = evaluateAudioClarity(metrics, targets);
    expect(verdict.ok).toBe(false);
    expect(verdict.codes).toContain('SILENT_OUTPUT');
    expect(verdict.codes).toContain('LOW_VOICED_RATIO');
    expect(metrics.rmsDbfs).toBe(-100);
    expect(metrics.voicedRatio).toBe(0);
  });

  it('M2: fails CLIPPING_EXCEEDED on 15% hard-clipped PCM', () => {
    const pcm = synthTonePcm({ durationMs: 600, amplitude: 8000 });
    const clipCount = Math.floor(pcm.length * 0.15);
    for (let i = 0; i < clipCount; i += 1) pcm[i] = i % 2 === 0 ? 32767 : -32768;

    const metrics = analyzePcmClarity(pcm, { sampleRate: 24000 });
    const verdict = evaluateAudioClarity(metrics, targets);
    expect(verdict.ok).toBe(false);
    expect(verdict.codes).toContain('CLIPPING_EXCEEDED');
    expect(metrics.clippingRatio).toBeGreaterThan(0.1);
  });

  it('fails LOW_VOICED_RATIO when speech occupies less than 35% of frames', () => {
    const pcm = new Int16Array(24000); // 1 s = 50 frames
    const burst = synthTonePcm({ durationMs: 120, amplitude: 14000 }); // 6 voiced frames = 12%
    pcm.set(burst, 0);

    const metrics = analyzePcmClarity(pcm, { sampleRate: 24000 });
    const verdict = evaluateAudioClarity(metrics, targets);
    expect(verdict.ok).toBe(false);
    expect(verdict.codes).toContain('LOW_VOICED_RATIO');
    expect(metrics.voicedRatio).toBeLessThan(targets.minVoicedRatio);
  });

  it('fails DC_OFFSET_EXCEEDED when signal carries large DC bias', () => {
    const pcm = synthTonePcm({ durationMs: 500, amplitude: 6000, dcOffset: 4000 });
    const metrics = analyzePcmClarity(pcm, { sampleRate: 24000 });
    const verdict = evaluateAudioClarity(metrics, targets);
    expect(verdict.ok).toBe(false);
    expect(verdict.codes).toContain('DC_OFFSET_EXCEEDED');
    expect(metrics.dcOffset).toBeGreaterThan(targets.maxDcOffset);
  });

  it('fails DROPOUT_STREAK_EXCEEDED on mid-speech zero-packet underrun streak', () => {
    const pcm = synthTonePcm({ durationMs: 800, amplitude: 9000 });
    const samplesPerFrame = 480; // 20 ms @ 24 kHz
    // Zero out 6 consecutive frames mid-utterance (frames 15..20)
    pcm.fill(0, 15 * samplesPerFrame, 21 * samplesPerFrame);

    const metrics = analyzePcmClarity(pcm, { sampleRate: 24000 });
    const verdict = evaluateAudioClarity(metrics, targets);
    expect(verdict.ok).toBe(false);
    expect(verdict.codes).toContain('DROPOUT_STREAK_EXCEEDED');
    expect(metrics.maxDropoutStreakFrames).toBe(6);
    expect(metrics.internalDropoutFrames).toBe(6);
  });

  it('fails EMPTY_AUDIO on empty PCM buffer', () => {
    const metrics = analyzePcmClarity(Buffer.alloc(0));
    const verdict = evaluateAudioClarity(metrics, targets);
    expect(verdict.ok).toBe(false);
    expect(verdict.codes).toEqual(['EMPTY_AUDIO']);
  });

  it('isVoicedFrame distinguishes active speech from silence', () => {
    expect(isVoicedFrame(new Int16Array(480))).toBe(false);
    expect(isVoicedFrame(synthTonePcm({ durationMs: 20, amplitude: 8000 }))).toBe(true);
  });
});
