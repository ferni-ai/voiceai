/**
 * A speaker print of one recording (TWIN_CONSENT_SPEAKER_MATCH): the audio decoded to
 * 16 kHz mono by ffmpeg, then embedded by the pinned neural speaker model.
 *
 * Browsers record webm/opus or mp4/aac, which Node can't decode, so ffmpeg (installed in
 * the UI server image) does it. The consent reading's print uses its first 30 seconds. A
 * sample is cloned whole, so samplePrintsOf prints every non-silent 10-second window of it, up
 * to 3 minutes, and a longer sample gets no prints. Null when the audio can't be decoded or
 * embedded; the caller treats that as no proof of who is speaking.
 *
 * @module services/custom-agent/speaker-print
 */

import { spawn } from 'node:child_process';
import { createLogger } from '../../utils/safe-logger.js';
import { extractSpeakerEmbedding } from '../voice-memory-enhanced.js';
import type { SpeakerPrint } from './domain/consent-speaker.js';

const log = createLogger({ module: 'SpeakerPrint' });

const SAMPLE_RATE = 16_000;
const READING_SECONDS = 30;
const SAMPLE_MAX_SECONDS = 180;
const WINDOW_SECONDS = 10;
const MIN_WINDOW_SECONDS = 3;
/**
 * Below this RMS (about -60 dBFS) a window is digital silence. Anything louder is checked,
 * however quiet: the whole file is cloned, so a quiet second voice must not slip past.
 */
const SILENT_RMS = 0.001;
const DECODE_TIMEOUT_MS = 20_000;
/** Prints made at once on one server (decode and model); the rest wait their turn. */
const MAX_DECODES = 2;
/** Requests that may wait for a turn; past this the server is busy and makes no print. */
const MAX_WAITING = 8;

let decoding = 0;
const waiting: Array<() => void> = [];

/** Runs `work` once fewer than MAX_DECODES are running, or gives null when too many wait. */
async function inTurn<T>(work: () => Promise<T | null>): Promise<T | null> {
  if (decoding >= MAX_DECODES) {
    if (waiting.length >= MAX_WAITING) {
      log.warn({ waiting: waiting.length }, 'Speaker print: server busy');
      return null;
    }
    await new Promise<void>((go) => {
      waiting.push(go);
    });
  }
  decoding++;
  try {
    return await work();
  } finally {
    decoding--;
    waiting.shift()?.();
  }
}

/** Runs `tool` (ffmpeg or ffprobe) on `audio` through a pipe; its stdout, or null on any failure. */
function runOnAudio(
  tool: 'ffmpeg' | 'ffprobe',
  args: string[],
  audio: Buffer
): Promise<Buffer | null> {
  return new Promise((resolve) => {
    const child = spawn(tool, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    const chunks: Buffer[] = [];
    let settled = false;
    const finish = (out: Buffer | null, why?: string): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (why) log.warn({ tool, why }, 'Speaker print: audio not read');
      resolve(out);
    };
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      finish(null, 'timeout');
    }, DECODE_TIMEOUT_MS);
    child.on('error', (error) => finish(null, String(error)));
    child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
    child.stderr.on('data', () => undefined); // drained so the tool never blocks on it
    child.on('close', (code) => {
      if (code !== 0) return finish(null, `exit ${String(code)}`);
      finish(Buffer.concat(chunks));
    });
    child.stdin.on('error', (error: NodeJS.ErrnoException) => {
      // ffmpeg stops reading once it has its seconds; its exit code still decides
      if (error.code !== 'EPIPE') finish(null, String(error));
    });
    child.stdin.end(audio);
  });
}

/** How many audio tracks `audio` holds, or null when it can't be read. */
async function audioTrackCount(audio: Buffer): Promise<number | null> {
  const args = ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index'];
  const out = await runOnAudio('ffprobe', [...args, '-of', 'csv=p=0', 'pipe:0'], audio);
  return out === null
    ? null
    : out
        .toString('utf8')
        .split('\n')
        .filter((l) => l.trim()).length;
}

/**
 * Decodes the first `seconds` of any audio ffmpeg reads into 16 kHz mono floats, or null.
 * Only a file with exactly one audio track: ffmpeg decodes one track, and the provider would
 * be sent the others unchecked.
 */
async function decodeToMono16k(audio: Buffer, seconds: number): Promise<Float32Array | null> {
  if ((await audioTrackCount(audio)) !== 1) return null;
  const args = ['-loglevel', 'error', '-i', 'pipe:0', '-t', String(seconds)];
  args.push('-ac', '1', '-ar', String(SAMPLE_RATE), '-f', 'f32le', 'pipe:1');
  const bytes = await runOnAudio('ffmpeg', args, audio);
  if (!bytes) return null;
  const usable = bytes.byteLength - (bytes.byteLength % 4);
  // Copied into an aligned buffer: a Buffer's offset into its pool may not be 4-aligned
  return new Float32Array(new Uint8Array(bytes.subarray(0, usable)).buffer);
}

/** The speaker print of `audio`, or null when it can't be decoded or embedded. Never rejects. */
export async function speakerPrintOf(audio: Buffer): Promise<SpeakerPrint | null> {
  try {
    // A spawn that throws at once (no process slots) rejects here instead of resolving null
    return await inTurn(async () => {
      const samples = await decodeToMono16k(audio, READING_SECONDS);
      if (!samples) return null;
      const embedding = await extractSpeakerEmbedding(samples);
      if (!embedding) return null;
      return { vector: Array.from(embedding.vector), method: embedding.method };
    });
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
 * One print per non-silent 10-second window of a voice sample, or null when it is longer than
 * 3 minutes, is all silence, any window can't be embedded, or too many wait. Never rejects.
 */
export async function samplePrintsOf(audio: Buffer): Promise<SpeakerPrint[] | null> {
  try {
    // The model runs inside the turn too, so a server makes at most MAX_DECODES prints at once
    return await inTurn(() => windowPrints(audio));
  } catch (error) {
    log.error({ error: String(error) }, 'Sample speaker prints failed');
    return null;
  }
}

async function windowPrints(audio: Buffer): Promise<SpeakerPrint[] | null> {
  // One second past the cap, so a sample longer than the cap is seen as longer
  const samples = await decodeToMono16k(audio, SAMPLE_MAX_SECONDS + 1);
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
    if (window.length < MIN_WINDOW_SECONDS * SAMPLE_RATE || rms(window) < SILENT_RMS) continue;
    const embedding = await extractSpeakerEmbedding(window);
    if (!embedding) return null;
    prints.push({ vector: Array.from(embedding.vector), method: embedding.method });
  }
  return prints.length ? prints : null;
}
