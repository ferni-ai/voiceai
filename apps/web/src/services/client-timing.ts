/**
 * Client Timing: call-start (`ferni.client_timing`, behind CLIENT_TIMING_SEND) and
 * per-turn relative monotonic intervals (`ferni.turn_trace`, behind VITE_GLASS_TO_GLASS_TRACING,
 * default 'false', < 512B JSON, zero emissions when off, zero PII).
 */
import { isClientTimingSendOn } from '../config/client-timing-send-flag.js';
import { createLogger } from '../utils/logger.js';
import { isAgentParticipant, type PresenceParticipant } from './agent-presence.js';
import type { AudioStartMoments } from './audio-start-timing.js';

const log = createLogger('ClientTiming');

export const CLIENT_TIMING_TOPIC = 'ferni.client_timing';
export const TURN_TRACE_TOPIC = 'ferni.turn_trace';
export const TURN_TRACE_VERSION = 1;
export const TURN_TRACE_MAX_BYTES = 512;
export const GLASS_TO_GLASS_STORAGE_KEY = 'ferni:flag:glass-to-glass-tracing';

const MAX_TURN_OFFSET_MS = 60_000;
const TRACE_ID_HEX = /^[0-9a-f]{32}$/;
const ALL_ZERO_TRACE = '00000000000000000000000000000000';

export interface CallStartMoments {
  tapAt: number;
  roomConnectedAt: number;
}

export interface ClientTimingRoom {
  localParticipant: {
    identity?: string;
    publishData(data: Uint8Array, options: { reliable: boolean; topic: string }): Promise<void>;
  };
}

type SpeakersHandler = (speakers: PresenceParticipant[]) => void;
type AttributesHandler = (changed: Record<string, string>, p: PresenceParticipant) => void;
type TrackHandler = (track: { kind?: string }, pub: unknown, p: PresenceParticipant) => void;

export interface TurnTimingRoom extends ClientTimingRoom {
  on(event: 'activeSpeakersChanged', cb: SpeakersHandler): unknown;
  off(event: 'activeSpeakersChanged', cb: SpeakersHandler): unknown;
  on(event: 'participantAttributesChanged', cb: AttributesHandler): unknown;
  off(event: 'participantAttributesChanged', cb: AttributesHandler): unknown;
  on(event: 'trackSubscribed', cb: TrackHandler): unknown;
  off(event: 'trackSubscribed', cb: TrackHandler): unknown;
}

export interface TurnTracePayload {
  readonly v: 1;
  readonly turnSeq: number;
  readonly traceId?: string;
  readonly platform: 'web';
  readonly micReleaseToAudioHeardMs: number;
  readonly agentTrackToFirstFrameMs?: number;
  readonly jitterBufferMs?: number;
  readonly audioUnderrunCount?: number;
}

export interface TurnAudioStats {
  readonly jitterBufferMs?: number;
  readonly audioUnderrunCount?: number;
}

export function isGlassToGlassTracingOn(): boolean {
  try {
    const override = localStorage.getItem(GLASS_TO_GLASS_STORAGE_KEY);
    if (override === 'true') return true;
    if (override === 'false') return false;
  } catch (error) {
    log.debug('localStorage unavailable for glass-to-glass tracing flag', { error: String(error) });
  }
  return import.meta.env.VITE_GLASS_TO_GLASS_TRACING === 'true';
}

const toEpochMs = (at: number | null): number | undefined =>
  at === null ? undefined : Math.round(performance.timeOrigin + at);

export function encodeClientTiming(call: CallStartMoments, audio: AudioStartMoments): Uint8Array {
  return new TextEncoder().encode(
    JSON.stringify({
      tapAt: toEpochMs(call.tapAt),
      roomConnectedAt: toEpochMs(call.roomConnectedAt),
      agentAudioTrackAt: toEpochMs(audio.trackAt),
      firstAudioHeardAt: toEpochMs(audio.playingAt),
      platform: 'web',
    })
  );
}

export function clientTimingSender(
  room: ClientTimingRoom,
  call: CallStartMoments
): ((audio: AudioStartMoments) => void) | undefined {
  if (!isClientTimingSendOn()) return undefined;
  return (audio) => {
    const options = { reliable: true, topic: CLIENT_TIMING_TOPIC };
    Promise.resolve(
      room.localParticipant.publishData(encodeClientTiming(call, audio), options)
    ).catch((error: unknown) => log.debug('Call-start timing not sent', { error: String(error) }));
  };
}

function cleanOffsetMs(value: number | undefined): number | undefined {
  if (value === undefined || !Number.isFinite(value) || value < 0) return undefined;
  const rounded = Math.round(value);
  return rounded <= MAX_TURN_OFFSET_MS ? rounded : undefined;
}

export function encodeTurnTrace(payload: TurnTracePayload): Uint8Array | null {
  const g2g = cleanOffsetMs(payload.micReleaseToAudioHeardMs);
  if (g2g === undefined || !Number.isInteger(payload.turnSeq) || payload.turnSeq < 1) return null;
  const trackMs = cleanOffsetMs(payload.agentTrackToFirstFrameMs);
  const jitterMs = cleanOffsetMs(payload.jitterBufferMs);
  const underruns =
    payload.audioUnderrunCount !== undefined &&
    Number.isInteger(payload.audioUnderrunCount) &&
    payload.audioUnderrunCount >= 0
      ? payload.audioUnderrunCount
      : undefined;
  const rawTrace = payload.traceId?.trim().toLowerCase();
  const traceId =
    rawTrace && TRACE_ID_HEX.test(rawTrace) && rawTrace !== ALL_ZERO_TRACE ? rawTrace : undefined;
  const bytes = new TextEncoder().encode(
    JSON.stringify({
      v: TURN_TRACE_VERSION,
      turnSeq: payload.turnSeq,
      ...(traceId ? { traceId } : {}),
      platform: 'web',
      micReleaseToAudioHeardMs: g2g,
      ...(trackMs !== undefined ? { agentTrackToFirstFrameMs: trackMs } : {}),
      ...(jitterMs !== undefined ? { jitterBufferMs: jitterMs } : {}),
      ...(underruns !== undefined ? { audioUnderrunCount: underruns } : {}),
    })
  );
  return bytes.byteLength <= TURN_TRACE_MAX_BYTES ? bytes : null;
}

export class TurnClientTimingTracker {
  private readonly now: () => number;
  private turnSeq = 0;
  private micReleaseAt: number | null = null;
  private agentTrackAt: number | null = null;
  private traceId: string | undefined;

  constructor(now: () => number = () => performance.now()) {
    this.now = now;
  }

  public onMicRelease(traceId?: string): void {
    this.turnSeq += 1;
    this.micReleaseAt = this.now();
    this.agentTrackAt = null;
    this.traceId = traceId;
  }

  public onAgentAudioTrack(): void {
    if (this.micReleaseAt !== null && this.agentTrackAt === null) this.agentTrackAt = this.now();
  }

  public onAgentAudioFirstFrame(
    stats?: TurnAudioStats
  ): { readonly payload: TurnTracePayload; readonly bytes: Uint8Array } | null {
    if (this.micReleaseAt === null) return null;
    const now = this.now();
    const payload: TurnTracePayload = {
      v: TURN_TRACE_VERSION,
      turnSeq: this.turnSeq,
      ...(this.traceId ? { traceId: this.traceId } : {}),
      platform: 'web',
      micReleaseToAudioHeardMs: Math.max(0, Math.round(now - this.micReleaseAt)),
      ...(this.agentTrackAt !== null
        ? { agentTrackToFirstFrameMs: Math.max(0, Math.round(now - this.agentTrackAt)) }
        : {}),
      ...(stats?.jitterBufferMs !== undefined
        ? { jitterBufferMs: Math.max(0, Math.round(stats.jitterBufferMs)) }
        : {}),
      ...(stats?.audioUnderrunCount !== undefined
        ? { audioUnderrunCount: stats.audioUnderrunCount }
        : {}),
    };
    this.micReleaseAt = null;
    this.agentTrackAt = null;
    this.traceId = undefined;
    const bytes = encodeTurnTrace(payload);
    return bytes ? { payload, bytes } : null;
  }
}

export function isTurnTimingRoom(room: unknown): room is TurnTimingRoom {
  if (typeof room !== 'object' || room === null) return false;
  const c = room as { localParticipant?: { publishData?: unknown }; on?: unknown; off?: unknown };
  return (
    typeof c.localParticipant?.publishData === 'function' &&
    typeof c.on === 'function' &&
    typeof c.off === 'function'
  );
}

export function watchTurnClientTiming(
  room: TurnTimingRoom,
  opts?: { readonly enabled?: boolean; readonly now?: () => number }
): () => void {
  if (!(opts?.enabled ?? isGlassToGlassTracingOn())) return () => undefined;
  const tracker = new TurnClientTimingTracker(opts?.now);
  let userWasSpeaking = false;
  const publishTurn = (): void => {
    const result = tracker.onAgentAudioFirstFrame();
    if (!result) return;
    const options = { reliable: true, topic: TURN_TRACE_TOPIC };
    Promise.resolve(room.localParticipant.publishData(result.bytes, options)).catch(
      (error: unknown) => log.debug('Turn trace not sent', { error: String(error) })
    );
  };
  const onSpeakers: SpeakersHandler = (speakers) => {
    const localId = room.localParticipant.identity;
    const speaking = localId !== undefined && speakers.some((s) => s.identity === localId);
    if (userWasSpeaking && !speaking) tracker.onMicRelease();
    userWasSpeaking = speaking;
    if (speakers.some((s) => isAgentParticipant(s))) publishTurn();
  };
  const onAttributes: AttributesHandler = (changed, p) => {
    if (isAgentParticipant(p) && changed['lk.agent.state'] === 'speaking') publishTurn();
  };
  const onTrack: TrackHandler = (track, _pub, p) => {
    if (track.kind === 'audio' && isAgentParticipant(p)) tracker.onAgentAudioTrack();
  };
  room.on('activeSpeakersChanged', onSpeakers);
  room.on('participantAttributesChanged', onAttributes);
  room.on('trackSubscribed', onTrack);
  return () => {
    room.off('activeSpeakersChanged', onSpeakers);
    room.off('participantAttributesChanged', onAttributes);
    room.off('trackSubscribed', onTrack);
  };
}
