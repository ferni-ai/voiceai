/**
 * A speaker print of one recording (TWIN_CONSENT_SPEAKER_MATCH): the audio decoded to
 * 16 kHz mono by ffmpeg, then embedded by the pinned neural speaker model.
 *
 * Browsers record webm/opus or mp4/aac, which Node can't decode, so ffmpeg (installed in
 * the UI server image) does it. Only the first 30 seconds are embedded, which bounds the
 * model's CPU per request and is far more than a print needs. Returns null when the audio
 * can't be decoded or embedded; the caller treats that as no proof of who is speaking.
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
const MAX_SECONDS = 30;
const DECODE_TIMEOUT_MS = 20_000;

/** Decodes any audio ffmpeg reads into 16 kHz mono float samples, or null. */
function decodeToMono16k(audio: Buffer): Promise<Float32Array | null> {
  return new Promise((resolve) => {
    const args = ['-loglevel', 'error', '-i', 'pipe:0', '-t', String(MAX_SECONDS)];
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
      // ffmpeg stops reading once it has its 30 seconds; its exit code still decides
      if (error.code !== 'EPIPE') finish(null, String(error));
    });
    child.stdin.end(audio);
  });
}

/** The speaker print of `audio`, or null when it can't be decoded or embedded. Never rejects. */
export async function speakerPrintOf(audio: Buffer): Promise<SpeakerPrint | null> {
  try {
    // A spawn that throws at once (no process slots) rejects here instead of resolving null
    const samples = await decodeToMono16k(audio);
    if (!samples) return null;
    const embedding = await extractSpeakerEmbedding(samples);
    if (!embedding) return null;
    return { vector: Array.from(embedding.vector), method: embedding.method };
  } catch (error) {
    log.error({ error: String(error) }, 'Speaker print failed');
    return null;
  }
}
