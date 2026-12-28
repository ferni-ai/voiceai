/**
 * Cartesia TTS Provider — implements ITTSProvider using Cartesia REST + WebSocket.
 *
 * Production TTS for persona voices:
 * - synthesize(): REST /tts/bytes (full buffer)
 * - synthesizeStreaming(): WebSocket /tts/websocket (first-byte streaming)
 *
 * Encoding: pcm_s16le @ 24kHz. No native addon required.
 *
 * @module speech/tts-gateway/providers/cartesia
 */

import { randomUUID } from 'node:crypto';

import { flagOn, type Env } from '../../../config/env-flag.js';
import { buildOutboundTraceHeaders } from '../../../observability/tracing/outbound-trace-headers.js';
import { createLogger } from '../../../utils/safe-logger.js';
import {
  CARTESIA_MODEL,
  CARTESIA_API_VERSION,
  CARTESIA_API_URL,
  cartesiaPronunciation,
} from '../../../config/voice-ids.js';
import type { ITTSProvider, SSMLProsodyConfig } from '../types.js';
import type { TTSLanguage } from '../reply-language.js';
import { CartesiaReplyStream, type ReplyStream } from './cartesia-reply-stream.js';
import { CartesiaSocket, DEFAULT_SOCKET_WARMTH } from './cartesia-socket.js';
import { protectSpell } from '../ssml/speech-markup.js';

const log = createLogger({ module: 'CartesiaTTSProvider' });

const BYTES_API = `${CARTESIA_API_URL.replace(/\/$/, '')}/tts/bytes`;
const WORDS_PER_MINUTE = 150;
const WS_OPEN_TIMEOUT_MS = 5_000;
const WS_STREAM_TIMEOUT_MS = 30_000;

function buildWebsocketUrl(apiKey: string): string {
  const base = CARTESIA_API_URL.replace(/^http/i, 'ws').replace(/\/$/, '');
  const params = new URLSearchParams({
    api_key: apiKey,
    cartesia_version: CARTESIA_API_VERSION,
  });
  return `${base}/tts/websocket?${params.toString()}`;
}

/**
 * Strip SSML and normalize text for Cartesia (tags get spoken literally otherwise).
 * `<spell>` is Cartesia markup (codes read character by character) and is kept,
 * but only when PAIRED — an unclosed `<spell>` is stripped like any other
 * stray tag (review L1: this used to keep a lone `<spell>` here, while the
 * SSML processor already stripped one; `protectSpell` is the shared source
 * of truth for which spell elements are real). Every break is stripped, so
 * a spell is never chained with one, including one nested inside it.
 */
function stripForCartesia(text: string): string {
  const { text: masked, restore } = protectSpell(text);
  const stripped = masked
    .replace(/<[^>]+>/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return restore(stripped);
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/**
 * The chunk's prosody as sonic-3 inline tags (rendered on both /tts/bytes and
 * the WebSocket). The gateway extracts speed/volume/emotion from the reply's
 * markup per chunk; without this the provider sent plain text and every
 * delivery cue was lost.
 */
export function prosodyTags(prosody?: SSMLProsodyConfig): string {
  if (!prosody) return '';
  const tags: string[] = [];
  if (prosody.speed !== undefined && prosody.speed !== 1) {
    tags.push(`<speed ratio="${clamp(prosody.speed, 0.6, 1.5)}"/>`);
  }
  if (prosody.volume !== undefined && prosody.volume !== 1) {
    tags.push(`<volume ratio="${clamp(prosody.volume, 0.5, 2)}"/>`);
  }
  if (prosody.emotion && /^[a-z_]+$/.test(prosody.emotion)) {
    tags.push(`<emotion value="${prosody.emotion}"/>`);
  }
  return tags.join('');
}

/** REST headers for Cartesia TTS with W3C traceparent when VOICE_DISTRIBUTED_TRACING=on. */
function buildCartesiaRestHeaders(apiKey: string, env: Env = process.env): Record<string, string> {
  return (
    buildOutboundTraceHeaders(
      {
        'Cartesia-Version': CARTESIA_API_VERSION,
        'X-API-Key': apiKey,
        'Content-Type': 'application/json',
      },
      env
    ) ?? {
      'Cartesia-Version': CARTESIA_API_VERSION,
      'X-API-Key': apiKey,
      'Content-Type': 'application/json',
    }
  );
}

const activeProviders = new Set<CartesiaTTSProvider>();

/** Close and release any session-isolated Cartesia WebSockets for a completed call. */
export function releaseCartesiaSession(sessionId: string): void {
  for (const provider of activeProviders) {
    provider.releaseSession(sessionId);
  }
}

export class CartesiaTTSProvider implements ITTSProvider {
  readonly name = 'cartesia';
  // TTS_SOCKET_WARM=on: ping sockets and reopen when dropped (cartesia-socket.ts).
  // Session-keyed pool isolates concurrent calls so one drop never fails all active calls.
  private readonly socket = this.createSocket();
  private readonly sessionSockets = new Map<string, CartesiaSocket>();

  constructor() {
    activeProviders.add(this);
  }

  private createSocket(): CartesiaSocket {
    return new CartesiaSocket(
      () => buildWebsocketUrl(process.env.CARTESIA_API_KEY ?? ''),
      WS_OPEN_TIMEOUT_MS,
      undefined,
      flagOn('TTS_SOCKET_WARM') ? DEFAULT_SOCKET_WARMTH : undefined
    );
  }

  private socketForSession(sessionId?: string): CartesiaSocket {
    if (!sessionId) return this.socket;
    let s = this.sessionSockets.get(sessionId);
    if (!s) {
      s = this.createSocket();
      this.sessionSockets.set(sessionId, s);
    }
    return s;
  }

  releaseSession(sessionId: string): void {
    const s = this.sessionSockets.get(sessionId);
    if (s) {
      this.sessionSockets.delete(sessionId);
      s.close();
    }
  }

  async synthesize(
    text: string,
    voiceId: string,
    prosody?: SSMLProsodyConfig,
    language: TTSLanguage = 'en'
  ): Promise<ArrayBuffer> {
    const apiKey = process.env.CARTESIA_API_KEY;
    if (!apiKey) {
      throw new Error('CARTESIA_API_KEY is not set');
    }

    const plainText = stripForCartesia(text);
    if (!plainText) {
      return new ArrayBuffer(0);
    }

    const body = {
      model_id: CARTESIA_MODEL,
      ...cartesiaPronunciation(),
      transcript: prosodyTags(prosody) + plainText,
      voice: { mode: 'id' as const, id: voiceId },
      output_format: {
        container: 'raw' as const,
        encoding: 'pcm_s16le' as const,
        sample_rate: 24000,
      },
      language,
    };

    const response = await fetch(BYTES_API, {
      method: 'POST',
      headers: buildCartesiaRestHeaders(apiKey),
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const errText = await response.text();
      log.error(
        { status: response.status, statusText: response.statusText, body: errText },
        'Cartesia TTS request failed'
      );
      throw new Error(`Cartesia TTS failed: ${response.status} ${response.statusText}`);
    }

    return response.arrayBuffer();
  }

  /**
   * Stream PCM audio as Cartesia generates it (WebSocket).
   * Yields s16le chunks for low TTFB — do NOT route Cartesia through
   * whole-text streaming in the gateway (that waits for the full LLM reply).
   */
  async *synthesizeStreaming(
    text: string,
    voiceId: string,
    prosody?: SSMLProsodyConfig,
    language: TTSLanguage = 'en',
    signal?: AbortSignal
  ): AsyncIterable<ArrayBuffer> {
    const apiKey = process.env.CARTESIA_API_KEY;
    if (!apiKey) {
      throw new Error('CARTESIA_API_KEY is not set');
    }

    const plainText = stripForCartesia(text);
    if (!plainText || signal?.aborted) {
      return;
    }

    const contextId = randomUUID();
    const queue: ArrayBuffer[] = [];
    let resolveWait: (() => void) | null = null;
    let waitTimer: ReturnType<typeof setTimeout> | null = null;
    let streamDone = false;
    let streamError: Error | null = null;
    let aborted = false;
    let lastActivity = Date.now();

    const clearWaitTimer = (): void => {
      if (waitTimer !== null) {
        clearTimeout(waitTimer);
        waitTimer = null;
      }
    };

    const wake = (): void => {
      if (resolveWait) {
        const resolve = resolveWait;
        resolveWait = null;
        resolve();
      }
    };

    const waitForEvent = (ms: number): Promise<boolean> =>
      new Promise<boolean>((resolve) => {
        const finish = (hadEvent: boolean): void => {
          clearWaitTimer();
          if (resolveWait === onWake) {
            resolveWait = null;
          }
          resolve(hadEvent);
        };
        const onWake = (): void => finish(true);
        resolveWait = onWake;
        waitTimer = setTimeout(() => finish(false), ms);
      });

    const onAbort = (): void => {
      aborted = true;
      wake();
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    try {
      await this.socket.send(
        contextId,
        {
          model_id: CARTESIA_MODEL,
          ...cartesiaPronunciation(),
          transcript: prosodyTags(prosody) + plainText,
          voice: { mode: 'id', id: voiceId },
          output_format: {
            container: 'raw',
            encoding: 'pcm_s16le',
            sample_rate: 24000,
          },
          language,
          context_id: contextId,
          continue: false,
        },
        {
          onChunk: (pcm) => {
            lastActivity = Date.now();
            queue.push(pcm);
            wake();
          },
          onDone: () => {
            streamDone = true;
            wake();
          },
          onError: (error) => {
            streamError = error;
            streamDone = true;
            wake();
          },
        }
      );

      lastActivity = Math.max(lastActivity, Date.now());

      while (true) {
        if (aborted) return;
        if (streamError) {
          throw streamError;
        }
        if (queue.length > 0) {
          yield queue.shift()!;
          continue;
        }
        if (streamDone) break;
        const remaining = lastActivity + WS_STREAM_TIMEOUT_MS - Date.now();
        if (remaining <= 0) {
          throw new Error(`Cartesia WebSocket stream timed out after ${WS_STREAM_TIMEOUT_MS}ms`);
        }
        const hadEvent = await waitForEvent(remaining);
        if (!hadEvent && queue.length === 0 && !streamDone && !streamError && !aborted) {
          throw new Error(`Cartesia WebSocket stream timed out after ${WS_STREAM_TIMEOUT_MS}ms`);
        }
      }

      log.debug(
        { contextId, textLen: plainText.length },
        'Cartesia WebSocket streaming TTS complete'
      );
    } finally {
      clearWaitTimer();
      resolveWait = null;
      signal?.removeEventListener('abort', onAbort);
      // Stopped early (interrupted, timed out, failed): stop Cartesia generating
      // for this context but keep the shared socket for the next chunk.
      if (streamDone) this.socket.release(contextId);
      else this.socket.cancel(contextId);
    }
  }

  /**
   * Voice a whole reply on one Cartesia context (continuations): the gateway
   * pushes each sentence as the LLM finishes it, and Cartesia keeps the tone
   * and pacing continuous across them. Put any inline tags on the first push.
   */
  openReplyStream(
    voiceId: string,
    language: () => TTSLanguage = () => 'en',
    sessionId?: string
  ): ReplyStream {
    // Request word timings for both aligned captions and TASTE2 boundary truncation
    // (without timestamps, boundary truncation computes charEnd=0 and wipes history).
    const timestamps = flagOn('TTS_ALIGNED_TRANSCRIPT') || flagOn('TASTE2_BOUNDARY_TRUNCATION');
    return new CartesiaReplyStream(
      this.socketForSession(sessionId),
      (transcript, more, contextId) => ({
        model_id: CARTESIA_MODEL,
        ...cartesiaPronunciation(),
        transcript,
        voice: { mode: 'id', id: voiceId },
        output_format: { container: 'raw', encoding: 'pcm_s16le', sample_rate: 24000 },
        // Read per push: the reply's language is fixed by its first words (#4062).
        language: language(),
        context_id: contextId,
        continue: more,
        // The gateway already sends whole sentences; server buffering only adds delay.
        max_buffer_delay_ms: 0,
        ...(timestamps && { add_timestamps: true }),
      }),
      WS_STREAM_TIMEOUT_MS
    );
  }

  /**
   * Open the shared socket ahead of the first chunk so its handshake overlaps
   * the LLM's thinking instead of delaying the first audio. Never throws.
   */
  prewarm(sessionId?: string): void {
    if (!process.env.CARTESIA_API_KEY) return;
    this.socketForSession(sessionId)
      .connect()
      .catch((error: unknown) =>
        log.warn({ error: String(error) }, 'Cartesia socket prewarm failed')
      );
  }

  /** Close the shared socket and all session-isolated sockets, stopping timers. */
  close(): void {
    this.socket.close();
    for (const s of this.sessionSockets.values()) s.close();
    this.sessionSockets.clear();
  }

  async isAvailable(): Promise<boolean> {
    return !!process.env.CARTESIA_API_KEY;
  }

  estimateDuration(text: string): number {
    const wordCount = text.split(/\s+/).filter(Boolean).length;
    return Math.round((wordCount / WORDS_PER_MINUTE) * 60 * 1000);
  }
}

// ─── Singleton ─────────────────────────────────────────────────────────────

let instance: CartesiaTTSProvider | null = null;

export function getCartesiaProvider(): CartesiaTTSProvider {
  if (!instance) {
    instance = new CartesiaTTSProvider();
  }
  return instance;
}

export function createCartesiaProvider(): CartesiaTTSProvider {
  return new CartesiaTTSProvider();
}

export function resetCartesiaProvider(): void {
  instance?.close();
  instance = null;
}
