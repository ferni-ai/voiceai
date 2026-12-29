/**
 * A speaker print of one recording (TWIN_CONSENT_SPEAKER_MATCH): the audio decoded to
 * 16 kHz mono by ffmpeg, then embedded by the pinned neural speaker model.
 *
 * Browsers record webm/opus or mp4/aac, which Node can't decode, so ffmpeg (installed in
 * the UI server image) does it. The consent reading's print uses its first 30 seconds; the
 * samples to clone are checked by checked-sample.ts with the same tools. Null when the
 * audio can't be decoded or embedded; the caller treats that as no proof of who is speaking.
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
const DECODE_TIMEOUT_MS = 20_000;
/** Prints made at once on one server (decode and model); the rest wait their turn. */
const MAX_DECODES = 2;
/** Requests that may wait for a turn; past this the server is busy and makes no print. */
const MAX_WAITING = 8;

let decoding = 0;
const waiting: Array<() => void> = [];

/** Runs `work` once fewer than MAX_DECODES are running, or gives null when too many wait. */
export async function inTurn<T>(work: () => Promise<T | null>): Promise<T | null> {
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
export function runOnAudio(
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

/** `bytes` of 32-bit floats as samples, copied into an aligned buffer (a Buffer's pool offset may not be). */
export function asFloats(bytes: Buffer): Float32Array {
  const usable = bytes.byteLength - (bytes.byteLength % 4);
  return new Float32Array(new Uint8Array(bytes.subarray(0, usable)).buffer);
}

/**
 * Decodes the first `seconds` of any audio ffmpeg reads into mono floats at `rate`, or null.
 * Only a file with exactly one audio track: ffmpeg decodes one track, and the provider would
 * be sent the others unchecked.
 */
export async function decodeToMono(
  audio: Buffer,
  seconds: number,
  rate = SAMPLE_RATE
): Promise<Float32Array | null> {
  if ((await audioTrackCount(audio)) !== 1) return null;
  const args = ['-loglevel', 'error', '-i', 'pipe:0', '-t', String(seconds)];
  args.push('-ac', '1', '-ar', String(rate), '-f', 'f32le', 'pipe:1');
  const bytes = await runOnAudio('ffmpeg', args, audio);
  return bytes ? asFloats(bytes) : null;
}

/** The speaker print of `audio`, or null when it can't be decoded or embedded. Never rejects. */
export async function speakerPrintOf(audio: Buffer): Promise<SpeakerPrint | null> {
  try {
    // A spawn that throws at once (no process slots) rejects here instead of resolving null
    return await inTurn(async () => {
      const samples = await decodeToMono(audio, READING_SECONDS);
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
