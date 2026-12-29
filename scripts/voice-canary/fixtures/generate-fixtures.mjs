// Deterministic procedural generator for synthetic 48 kHz mono s16le PCM canary fixtures.
// Produces voiced harmonic speech-envelope utterances with zero TTS API dependency and zero PII.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const FIXTURE_SAMPLE_RATE = 48000;
export const FIXTURE_CHANNELS = 1;
export const FIXTURE_ENCODING = 's16le';
export const FIXTURE_FRAME_MS = 20;
export const MAX_FIXTURE_BYTES = 150 * 1024;

// Speech the agent must answer can't be synthesized here: a vowel buzz has no words, so
// the STT hears nothing and the agent never replies (dev, 2026-12-28: TURN1_TIMEOUT).
// Turn 1 is one spoken line rendered once with scripts/voice-eval/caller-tts.mjs
// (voice c894559e-d529-4d70-a6fb-3330ecf7ef6b, 60 ms lead-in and the tail trimmed to fit
// MAX_FIXTURE_BYTES, 20 ms fade-out) and committed; this script keeps it and its manifest entry.
export const RECORDED_FIXTURES = [
  {
    file: 'turn1-ping.pcm',
    role: 'turn1',
    durationMs: 1600,
    text: 'Hi Ferni, can you hear me?',
  },
];

// Barge-in only needs voice activity, so a procedural utterance is enough.
export const FIXTURE_SPECS = [
  {
    file: 'barge-in-interrupt.pcm',
    role: 'barge_in',
    durationMs: 900,
    baseFreqHz: 175,
    targetRms: 0.2,
    syllables: [
      { startMs: 20, endMs: 280, f1: 660, f2: 1720, pitchMul: 1.15 },
      { startMs: 320, endMs: 580, f1: 500, f2: 1420, pitchMul: 1.06 },
      { startMs: 620, endMs: 860, f1: 590, f2: 1620, pitchMul: 1.02 },
    ],
  },
];

export function sha256Hex(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

function syllableEnvelope(tMs, startMs, endMs) {
  if (tMs < startMs || tMs > endMs) return 0;
  const edge = Math.min(1, (tMs - startMs) / 25, (endMs - tMs) / 35);
  return Math.sin((Math.PI * edge) / 2);
}

/** Synthesize deterministic 48 kHz mono s16le voiced harmonic speech-like PCM. */
export function synthesizeUtterance(spec, sampleRate = FIXTURE_SAMPLE_RATE) {
  const sampleCount = Math.round((spec.durationMs / 1000) * sampleRate);
  const raw = new Float64Array(sampleCount);
  const twoPi = 2 * Math.PI;
  let mean = 0;

  for (let i = 0; i < sampleCount; i += 1) {
    const tSec = i / sampleRate;
    const tMs = tSec * 1000;
    let sample = 0;
    for (const syl of spec.syllables) {
      const env = syllableEnvelope(tMs, syl.startMs, syl.endMs);
      if (env === 0) continue;
      const f0 = spec.baseFreqHz * syl.pitchMul * (1 + 0.03 * Math.sin(twoPi * 3.5 * tSec));
      sample +=
        env *
        (0.48 * Math.sin(twoPi * f0 * tSec) +
          0.3 * Math.sin(twoPi * 2 * f0 * tSec + 0.3) +
          0.24 * Math.sin(twoPi * syl.f1 * tSec + 0.7) +
          0.14 * Math.sin(twoPi * syl.f2 * tSec + 1.1) +
          0.07 * Math.sin(twoPi * 3 * f0 * tSec + 1.7));
    }
    raw[i] = sample;
    mean += sample;
  }
  mean /= sampleCount || 1;

  let sumSq = 0;
  for (let i = 0; i < sampleCount; i += 1) {
    raw[i] -= mean;
    sumSq += raw[i] * raw[i];
  }
  const gain = spec.targetRms / (Math.sqrt(sumSq / (sampleCount || 1)) || 1);
  const out = Buffer.alloc(sampleCount * 2);
  for (let i = 0; i < sampleCount; i += 1) {
    out.writeInt16LE(Math.round(Math.max(-0.92, Math.min(0.92, raw[i] * gain)) * 32767), i * 2);
  }
  return out;
}

/** Verify committed fixtures against manifest.json SHA-256 checksums and byte sizes. */
export function verifyFixtureManifest(fixturesDir) {
  const manifest = JSON.parse(readFileSync(join(fixturesDir, 'manifest.json'), 'utf8'));
  const loaded = {};
  const errors = [];

  for (const entry of manifest.fixtures) {
    const filePath = join(fixturesDir, entry.file);
    const buf = readFileSync(filePath);
    if (buf.length !== entry.bytes) errors.push(`FIXTURE_SIZE_MISMATCH:${entry.file}`);
    if (buf.length > MAX_FIXTURE_BYTES) errors.push(`FIXTURE_TOO_LARGE:${entry.file}`);
    if (sha256Hex(buf) !== entry.sha256) errors.push(`FIXTURE_CHECKSUM_MISMATCH:${entry.file}`);
    loaded[entry.role] = { ...entry, buffer: buf, filePath };
  }
  return { ok: errors.length === 0, errors, manifest, fixtures: loaded };
}

function writeFixturesToDir(fixturesDir) {
  const fixtures = FIXTURE_SPECS.map((spec) => {
    const buf = synthesizeUtterance(spec);
    if (buf.length > MAX_FIXTURE_BYTES) {
      throw new Error(`Fixture ${spec.file} exceeds ${MAX_FIXTURE_BYTES} bytes (${buf.length})`);
    }
    writeFileSync(join(fixturesDir, spec.file), buf);
    return {
      file: spec.file,
      role: spec.role,
      durationMs: spec.durationMs,
      bytes: buf.length,
      sha256: sha256Hex(buf),
    };
  });
  for (const rec of RECORDED_FIXTURES) {
    const buf = readFileSync(join(fixturesDir, rec.file));
    fixtures.unshift({
      file: rec.file,
      role: rec.role,
      durationMs: rec.durationMs,
      bytes: buf.length,
      sha256: sha256Hex(buf),
    });
  }
  const manifest = {
    version: 1,
    sampleRate: FIXTURE_SAMPLE_RATE,
    channels: FIXTURE_CHANNELS,
    encoding: FIXTURE_ENCODING,
    frameDurationMs: FIXTURE_FRAME_MS,
    fixtures,
  };
  writeFileSync(join(fixturesDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const manifest = writeFixturesToDir(dirname(fileURLToPath(import.meta.url)));
  process.stdout.write(`${JSON.stringify(manifest, null, 2)}\n`);
}
