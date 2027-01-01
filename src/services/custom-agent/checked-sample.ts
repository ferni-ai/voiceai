/**
 * Voice samples checked against the consent reader (TWIN_CONSENT_SPEAKER_MATCH), and the
 * exact audio that was checked, which is what gets stored and cloned.
 *
 * Checking the uploaded file and then cloning the file itself left gaps: a second voice in
 * a stereo channel that cancels out of a mono mix, a second voice behind a timestamp gap
 * past the decode cap, a voice too quiet to check that the provider can turn back up. So
 * the sample is decoded once to 48 kHz mono (one audio track only, at most 3 minutes),
 * every 10-second window of that audio is printed at 16 kHz, windows of digital silence
 * are zeroed instead of skipped, and that audio, as a WAV, replaces the upload.
 *
 * @module services/custom-agent/checked-sample
 */

import { createLogger } from '../../utils/safe-logger.js';
import { extractSpeakerEmbedding } from '../voice-memory-enhanced.js';
import type { SpeakerPrint } from './domain/consent-speaker.js';
import { asFloats, decodeToMono, inTurn, runOnAudio } from './speaker-print.js';

const log = createLogger({ module: 'CheckedSample' });

const CLONE_RATE = 48_000;
const PRINT_RATE = 16_000;
const MAX_SECONDS = 180;
const WINDOW_SECONDS = 10;
const MIN_WINDOW_SECONDS = 3;
/** Below this RMS (about -60 dBFS) a window is digital silence: zeroed, never printed. */
const SILENT_RMS = 0.001;

/** A sample's prints and the audio they were made from, the only audio to store or clone. */
export interface CheckedSample {
  prints: SpeakerPrint[];
  wav: Buffer<ArrayBuffer>;
}

function rms(samples: Float32Array): number {
  let sum = 0;
  for (const x of samples) sum += x * x;
  return samples.length ? Math.sqrt(sum / samples.length) : 0;
}

/** `samples` (mono, -1..1) as a 16-bit PCM WAV file at `rate`. */
function asWav(samples: Float32Array, rate: number): Buffer<ArrayBuffer> {
  const data = Buffer.alloc(samples.length * 2);
  samples.forEach((x, i) =>
    data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x)) * 32767), i * 2)
  );
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

/** The 10-second windows of `length` samples at `rate`, a short tail joined to the one before. */
function windows(length: number, rate: number): Array<[number, number]> {
  const step = WINDOW_SECONDS * rate;
  const spans: Array<[number, number]> = [];
  for (let start = 0; start < length;) {
    const end = length - (start + step) < MIN_WINDOW_SECONDS * rate ? length : start + step;
    spans.push([start, end]);
    start = end;
  }
  return spans;
}

async function check(audio: Buffer): Promise<CheckedSample | null> {
  // One second past the cap, so a sample longer than the cap is seen as longer
  const clip = await decodeToMono(audio, MAX_SECONDS + 1, CLONE_RATE);
  if (!clip) return null;
  if (clip.length > MAX_SECONDS * CLONE_RATE) {
    log.warn({ seconds: clip.length / CLONE_RATE }, 'Checked sample: too long');
    return null;
  }
  // The prints come from this same audio, resampled, so what is checked is what is kept
  const raw = Buffer.from(clip.buffer, clip.byteOffset, clip.byteLength);
  const args = ['-loglevel', 'error', '-f', 'f32le', '-ar', String(CLONE_RATE), '-ac', '1'];
  args.push('-i', 'pipe:0', '-ar', String(PRINT_RATE), '-f', 'f32le', 'pipe:1');
  const resampled = await runOnAudio('ffmpeg', args, raw);
  if (!resampled) return null;
  const forPrints = asFloats(resampled);

  const prints: SpeakerPrint[] = [];
  for (const [start, end] of windows(clip.length, CLONE_RATE)) {
    if (end - start < MIN_WINDOW_SECONDS * CLONE_RATE) continue; // a clip under 3 s: no print
    const ratio = PRINT_RATE / CLONE_RATE;
    const window = forPrints.subarray(Math.floor(start * ratio), Math.floor(end * ratio));
    if (rms(clip.subarray(start, end)) < SILENT_RMS) {
      clip.fill(0, start, end); // nothing below the check is kept to be turned back up
      continue;
    }
    const embedding = await extractSpeakerEmbedding(window);
    if (!embedding) return null;
    prints.push({ vector: Array.from(embedding.vector), method: embedding.method });
  }
  return prints.length ? { prints, wav: asWav(clip, CLONE_RATE) } : null;
}

/**
 * Checks a voice sample: its prints, one per non-silent window, and the checked audio as a
 * WAV. Null when it has more than one audio track, is over 3 minutes or all silence, a window
 * can't be embedded, or the server is busy. Never rejects.
 */
export async function checkedSample(audio: Buffer): Promise<CheckedSample | null> {
  try {
    // Decode and model run inside one turn, so a server checks at most two samples at once
    return await inTurn(() => check(audio));
  } catch (error) {
    log.error({ error: String(error) }, 'Sample check failed');
    return null;
  }
}
