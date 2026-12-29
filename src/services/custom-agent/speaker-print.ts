/**
 * A speaker print of one recording (TWIN_CONSENT_SPEAKER_MATCH): the audio decoded to
 * 16 kHz mono by ffmpeg, then embedded by the pinned neural speaker model.
 *
 * Browsers record webm/opus or mp4/aac, which Node can't decode, so ffmpeg (installed in
 * the UI server image) does it. The consent reading's print uses its first 30 seconds. A
 * sample is cloned whole, so samplePrintsOf prints every voiced 10-second window of it, up
 * to 3 minutes, and a longer sample gets no prints. Null when the audio can't be decoded or
 * embedded; the caller treats that as no proof of who is speaking.
 *
 * @module services/custom-agent/speaker-print
 */

import { spawn } from 'node:child_process';
import { createLogger } from '../../utils/safe-logger.js';
// eslint-disable-next-line no-restricted-imports -- ESM NodeNext has no path aliases
import { extractSpeakerEmbedding } from '../voice-memory-enhanced.js';
import type { SpeakerPrint } from './domain/consent-speaker.js';

const log = createLogger({ module: 'SpeakerPrint' });

const SAMPLE_RATE = 16_000;
const READING_SECONDS = 30;
const SAMPLE_MAX_SECONDS = 180;
const WINDOW_SECONDS = 10;
const MIN_WINDOW_SECONDS = 3;
/** Below this RMS a window is silence or breath: it says nothing about who is speaking. */
const VOICED_RMS = 0.01;
const DECODE_TIMEOUT_MS = 20_000;
/** ffmpeg processes at once on one server; the rest wait their turn. */
const MAX_DECODES = 2;

let decoding = 0;
const waiting: Array<() => void> = [];

/** Runs `work` once fewer than MAX_DECODES decodes are running. */
async function inTurn<T>(work: () => Promise<T>): Promise<T> {
  if (decoding >= MAX_DECODES) await new Promise<void>((go) => waiting.push(go));
  decoding++;
  try {
    return await work();
  } finally {
    decoding--;
    waiting.shift()?.();
  }
}

/** Decodes the first `seconds` of any audio ffmpeg reads into 16 kHz mono floats, or null. */
function decodeToMono16k(audio: Buffer, seconds: number): Promise<Float32Array | null> {
  return new Promise((resolve) => {
    const args = ['-loglevel', 'error', '-i', 'pipe:0', '-t', String(seconds)];
    args.push('-ac', '1', '-ar', String(SAMPLE_RATE), '-f', 'f32le', 'pipe:1');
    const child = spawn('ffmpeg', args, { stdio: ['pipe', 'pipe', 'pipe'] });
    const chunks: Buffer[] = [];
    let settled = false;
    const finish = (samples: Float32Array | null, why?: string): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (why) log.warn({ why }, 'Speaker print: audio not decoded');
      resolve(samples);
    };
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      finish(null, 'timeout');
    }, DECODE_TIMEOUT_MS);
    child.on('error', (error) => finish(null, String(error)));
    child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
    child.stderr.on('data', () => undefined); // drained so ffmpeg never blocks on it
    child.on('close', (code) => {
      if (code !== 0) return finish(null, `ffmpeg exit ${String(code)}`);
      const bytes = Buffer.concat(chunks);
      const usable = bytes.byteLength - (bytes.byteLength % 4);
      // Copied into an aligned buffer: a Buffer's offset into its pool may not be 4-aligned
      finish(new Float32Array(new Uint8Array(bytes.subarray(0, usable)).buffer));
    });
    child.stdin.on('error', (error: NodeJS.ErrnoException) => {
      // ffmpeg stops reading once it has its seconds; its exit code still decides
      if (error.code !== 'EPIPE') finish(null, String(error));
    });
    child.stdin.end(audio);
  });
}

/** The speaker print of `audio`, or null when it can't be decoded or embedded. Never rejects. */
export async function speakerPrintOf(audio: Buffer): Promise<SpeakerPrint | null> {
  try {
    // A spawn that throws at once (no process slots) rejects here instead of resolving null
    const samples = await inTurn(() => decodeToMono16k(audio, READING_SECONDS));
    if (!samples) return null;
    const embedding = await extractSpeakerEmbedding(samples);
    if (!embedding) return null;
    return { vector: Array.from(embedding.vector), method: embedding.method };
  } catch (error) {
    log.error({ error: String(error) }, 'Speaker print failed');
    return null;
  }
}

function rms(samples: Float32Array): number {
  let sum = 0;
  for (const x of samples) sum += x * x;
  return samples.length ? Math.sqrt(sum / samples.length) : 0;
}

/**
 * One print per voiced 10-second window of a voice sample, or null when it is longer than
 * 3 minutes, has no voiced window, or any voiced window can't be embedded. Never rejects.
 */
export async function samplePrintsOf(audio: Buffer): Promise<SpeakerPrint[] | null> {
  try {
    // One second past the cap, so a sample longer than the cap is seen as longer
    const samples = await inTurn(() => decodeToMono16k(audio, SAMPLE_MAX_SECONDS + 1));
    if (!samples) return null;
    if (samples.length > SAMPLE_MAX_SECONDS * SAMPLE_RATE) {
      log.warn({ seconds: samples.length / SAMPLE_RATE }, 'Speaker print: sample too long');
      return null;
    }
    const prints: SpeakerPrint[] = [];
    const step = WINDOW_SECONDS * SAMPLE_RATE;
    for (let start = 0; start < samples.length;) {
      // A short tail joins the window before it, so no stretch of the sample goes unchecked
      const end =
        samples.length - (start + step) < MIN_WINDOW_SECONDS * SAMPLE_RATE
          ? samples.length
          : start + step;
      const window = samples.subarray(start, end);
      start = end;
      if (window.length < MIN_WINDOW_SECONDS * SAMPLE_RATE || rms(window) < VOICED_RMS) continue;
      const embedding = await extractSpeakerEmbedding(window);
      if (!embedding) return null;
      prints.push({ vector: Array.from(embedding.vector), method: embedding.method });
    }
    return prints.length ? prints : null;
  } catch (error) {
    log.error({ error: String(error) }, 'Sample speaker prints failed');
    return null;
  }
}
