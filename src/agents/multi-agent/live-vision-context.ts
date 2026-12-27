/**
 * Real-Time Shared Vision Context ("Look at This With Me", `LIVE_VISION_CONTEXT`, off by default).
 *
 * Lets the caller share live camera or screen frames over the active LiveKit room without
 * disrupting full-duplex voice latency:
 * - Accepts `vision_frame` packets strictly from the verified owner identity (never guests).
 * - Throttles to >= 1000 ms and keeps only the newest frame. An unchanged picture still being
 *   sent stays fresh.
 * - Attaches the fresh frame (<= 15 s) into every outgoing LLM `ChatContext` via
 *   `llm.createImageContent`: one turn makes several requests (early drafts, then the reply).
 *
 * @module agents/multi-agent/live-vision-context
 */

import { getJobContext, llm } from '@livekit/agents';
import { flagOn, type Env } from '../../config/env-flag.js';
import { crisisHeldThisCall } from '../../utils/crisis-memory-hold.js';
import { minorHeld } from '../../utils/minor-care.js';
import { createLogger } from '../../utils/safe-logger.js';
import { detectCrisis } from '../safety/crisis-guard.js';
import type { LiveCallBehaviorsInput } from './live-call-behaviors.js';

const log = createLogger({ module: 'LiveVisionContext' });

function liveVisionContextOn(env: Env = process.env): boolean {
  return flagOn('LIVE_VISION_CONTEXT', env);
}

/** LiveKit Byte Stream topic used by mobile/web clients for full-size (> 15 KiB) vision frames. */
const VISION_BYTE_STREAM_TOPIC = 'ferni.vision';

const MIN_FRAME_INTERVAL_MS = 1000;
const MAX_FRAME_AGE_MS = 15_000;
const MAX_BASE64_LEN = 450_000; // ~337.5 KB JPEG cap
const MAX_STREAM_BYTES = 337_500;
const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);

type VisionSource = 'camera' | 'screen' | 'photo';

function normalizeVisionSource(raw: unknown): VisionSource {
  if (raw === 'screen') return 'screen';
  if (raw === 'photo') return 'photo';
  return 'camera';
}

interface SharedVisionFrame {
  readonly mimeType: string;
  readonly base64Data: string;
  readonly source: VisionSource;
  readonly captionHint?: string;
  readonly capturedAtMs: number;
}

interface VisionByteStreamInfoLike {
  readonly mimeType?: string;
  readonly totalSize?: number;
  readonly attributes?: Record<string, string>;
}

interface VisionByteStreamReaderLike extends AsyncIterable<Uint8Array> {
  readonly info: VisionByteStreamInfoLike;
}

type VisionByteStreamHandler = (
  reader: VisionByteStreamReaderLike,
  participantInfo: { readonly identity?: string }
) => void;

interface VisionRoomLike {
  readonly on: (
    event: string,
    handler: (payload: Uint8Array, participant?: { identity?: string }) => void
  ) => unknown;
  readonly off: (
    event: string,
    handler: (payload: Uint8Array, participant?: { identity?: string }) => void
  ) => unknown;
  readonly registerByteStreamHandler?: (topic: string, handler: VisionByteStreamHandler) => unknown;
  readonly unregisterByteStreamHandler?: (topic: string) => unknown;
}

interface VisionState {
  readonly ownerIdentity?: string;
  latest: SharedVisionFrame | null;
  lastAcceptedAtMs: number;
  crisisSuppressed: boolean;
  expiryTimer: ReturnType<typeof setTimeout> | null;
}

const visionBySessionId = new Map<string, VisionState>();

function clearStoredFrame(state: VisionState): void {
  if (state.expiryTimer) {
    clearTimeout(state.expiryTimer);
    state.expiryTimer = null;
  }
  state.latest = null;
}

/** Ingest one owner camera/screen/photo frame with throttle. Returns true if accepted. */
function ingestSharedVisionFrame(
  sessionId: string,
  frame: {
    readonly mimeType: string;
    readonly base64Data: string;
    readonly source?: VisionSource;
    readonly captionHint?: string;
    readonly senderIdentity?: string;
    readonly nowMs?: number;
  }
): boolean {
  const state = visionBySessionId.get(sessionId);
  if (!state) return false;
  if (state.crisisSuppressed || crisisHeldThisCall(sessionId)) {
    state.crisisSuppressed = true;
    clearStoredFrame(state);
    return false;
  }
  if (state.ownerIdentity && frame.senderIdentity !== state.ownerIdentity) {
    return false;
  }
  const normalizedMime = frame.mimeType.trim().toLowerCase();
  if (!ALLOWED_MIME.has(normalizedMime) || !frame.base64Data) return false;
  if (frame.base64Data.length > MAX_BASE64_LEN) return false;

  const nowMs = frame.nowMs ?? Date.now();
  if (nowMs - state.lastAcceptedAtMs < MIN_FRAME_INTERVAL_MS) return false;

  clearStoredFrame(state);
  const stored: SharedVisionFrame = {
    mimeType: normalizedMime,
    base64Data: frame.base64Data,
    source: normalizeVisionSource(frame.source),
    captionHint: frame.captionHint?.trim().slice(0, 120),
    capturedAtMs: nowMs,
  };
  state.latest = stored;
  state.lastAcceptedAtMs = nowMs;
  const timer = setTimeout(() => {
    if (state.latest === stored) {
      state.latest = null;
      state.expiryTimer = null;
    }
  }, MAX_FRAME_AGE_MS);
  timer.unref?.();
  state.expiryTimer = timer;
  log.info(
    { sessionId, source: stored.source, bytes: frame.base64Data.length },
    'LIVE_VISION_FRAME_INGESTED'
  );
  return true;
}

async function ingestVisionByteStream(
  sessionId: string,
  reader: VisionByteStreamReaderLike,
  participantInfo?: { readonly identity?: string }
): Promise<boolean> {
  const state = visionBySessionId.get(sessionId);
  if (!state) return false;
  if (state.crisisSuppressed || crisisHeldThisCall(sessionId)) {
    state.crisisSuppressed = true;
    clearStoredFrame(state);
    return false;
  }
  if (state.ownerIdentity && participantInfo?.identity !== state.ownerIdentity) {
    return false;
  }
  const attrs = reader.info.attributes ?? {};
  const mimeType = (reader.info.mimeType || attrs.mimeType || '').trim().toLowerCase();
  if (!ALLOWED_MIME.has(mimeType)) return false;
  if (typeof reader.info.totalSize === 'number' && reader.info.totalSize > MAX_STREAM_BYTES) {
    return false;
  }

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    for await (const chunk of reader) {
      if (state.crisisSuppressed || crisisHeldThisCall(sessionId)) {
        state.crisisSuppressed = true;
        clearStoredFrame(state);
        return false;
      }
      totalBytes += chunk.byteLength;
      if (totalBytes > MAX_STREAM_BYTES) return false;
      chunks.push(chunk);
    }
  } catch (err) {
    log.warn({ sessionId, err }, 'LIVE_VISION_STREAM_READ_FAILED');
    return false;
  }
  if (totalBytes === 0) return false;

  const base64Data = Buffer.concat(chunks, totalBytes).toString('base64');
  return ingestSharedVisionFrame(sessionId, {
    mimeType,
    base64Data,
    source: normalizeVisionSource(attrs.source),
    captionHint: typeof attrs.captionHint === 'string' ? attrs.captionHint : undefined,
    senderIdentity: participantInfo?.identity,
  });
}

/**
 * The latest shared frame if fresh (<= 15 s), for every request that asks: an early draft
 * must not use up the frame the spoken reply needs. A crisis in the transcript or on the
 * call ends vision instead, and a call held for a likely minor (MINOR_CARE) gets no image.
 */
export function consumeSessionVisionImage(
  sessionId: string,
  transcript = '',
  nowMs = Date.now()
): { readonly image: llm.ImageContent; readonly note: string } | null {
  const state = visionBySessionId.get(sessionId);
  if (
    state?.crisisSuppressed ||
    crisisHeldThisCall(sessionId) ||
    (transcript && detectCrisis(transcript).isCrisis)
  ) {
    if (state) {
      state.crisisSuppressed = true;
      clearStoredFrame(state);
    }
    return null;
  }
  const frame = state?.latest;
  if (!frame) return null;
  if (minorHeld(sessionId) || nowMs - frame.capturedAtMs > MAX_FRAME_AGE_MS) {
    clearStoredFrame(state);
    return null;
  }

  const dataUrl = `data:${frame.mimeType};base64,${frame.base64Data}`;
  const image = llm.createImageContent({
    image: dataUrl,
    inferenceDetail: 'auto',
    mimeType: frame.mimeType,
  });
  const hint = frame.captionHint ? ` (${frame.captionHint})` : '';
  const prefix =
    frame.source === 'photo'
      ? 'Shared photo from caller'
      : `Live ${frame.source} frame shared by caller`;
  const note = `[${prefix}${hint} — look closely and answer naturally without saying "based on the image provided".]`;
  return { image, note };
}

function isVisionRoom(val: unknown): val is VisionRoomLike {
  return (
    typeof val === 'object' &&
    val !== null &&
    'on' in val &&
    'off' in val &&
    typeof val.on === 'function' &&
    typeof val.off === 'function'
  );
}

/** Attach live owner vision frame listeners (Byte Stream + data packet) on the active LiveKit room. */
export function installLiveVisionContext(
  input: LiveCallBehaviorsInput,
  env: Env = process.env,
  roomOverride?: VisionRoomLike,
  onFrameIngested?: (accepted: boolean) => void
): (() => void) | null {
  if (!liveVisionContextOn(env)) return null;
  let room: VisionRoomLike | null = roomOverride ?? null;
  if (!room) {
    try {
      const { room: ctxRoom } = getJobContext() as { room?: unknown };
      if (isVisionRoom(ctxRoom)) room = ctxRoom;
    } catch {
      room = null;
    }
  }
  const state: VisionState = {
    ownerIdentity: input.userId,
    latest: null,
    lastAcceptedAtMs: -Infinity,
    crisisSuppressed: crisisHeldThisCall(input.sessionId),
    expiryTimer: null,
  };
  visionBySessionId.set(input.sessionId, state);

  const onData = (payload: Uint8Array, participant?: { identity?: string }): void => {
    let parsed: Record<string, unknown>;
    try {
      const raw: unknown = JSON.parse(new TextDecoder().decode(payload));
      if (typeof raw !== 'object' || raw === null) return;
      parsed = raw as Record<string, unknown>;
    } catch {
      return;
    }
    if (parsed.type !== 'vision_frame') return;
    if (typeof parsed.mimeType !== 'string' || typeof parsed.base64 !== 'string') return;
    const accepted = ingestSharedVisionFrame(input.sessionId, {
      mimeType: parsed.mimeType,
      base64Data: parsed.base64,
      source: normalizeVisionSource(parsed.source),
      captionHint: typeof parsed.captionHint === 'string' ? parsed.captionHint : undefined,
      senderIdentity: participant?.identity,
    });
    onFrameIngested?.(accepted);
  };

  const onByteStream: VisionByteStreamHandler = (reader, participantInfo) => {
    void ingestVisionByteStream(input.sessionId, reader, participantInfo).then((accepted) => {
      onFrameIngested?.(accepted);
    });
  };

  room?.on('dataReceived', onData);
  try {
    room?.registerByteStreamHandler?.(VISION_BYTE_STREAM_TOPIC, onByteStream);
  } catch (err) {
    log.warn({ sessionId: input.sessionId, err }, 'LIVE_VISION_BYTE_STREAM_REGISTER_FAILED');
  }
  const detach = (): void => {
    room?.off('dataReceived', onData);
    try {
      room?.unregisterByteStreamHandler?.(VISION_BYTE_STREAM_TOPIC);
    } catch (err) {
      log.warn({ sessionId: input.sessionId, err }, 'LIVE_VISION_BYTE_STREAM_UNREGISTER_FAILED');
    }
    clearStoredFrame(state);
    if (visionBySessionId.get(input.sessionId) === state) {
      visionBySessionId.delete(input.sessionId);
    }
  };
  input.cleanupFunctions.push(detach);
  return detach;
}
