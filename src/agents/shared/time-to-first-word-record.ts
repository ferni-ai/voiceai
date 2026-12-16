/**
 * The TTFW line's numbers: pure calculation, no clocks, no I/O.
 *
 * Server marks are monotonic ms (performance.now()) in the agent process.
 * Client moments are epoch ms on the caller's device, so they are only ever
 * compared with each other (offsets), never with server marks: the two clocks
 * can disagree by seconds.
 *
 * @module agents/shared/time-to-first-word-record
 */
import { ParticipantKind } from '@livekit/rtc-node';

/** Data topic the app sends its own call-start moments on. */
export const CLIENT_TIMING_TOPIC = 'ferni.client_timing';
/** Data topic the app sends per-turn relative monotonic timing offsets on. */
export const TURN_TRACE_TOPIC = 'ferni.turn_trace';
/** Current schema version for `ferni.turn_trace` payloads. */
const TURN_TRACE_VERSION = 1;
/** Hard byte ceiling for `ferni.turn_trace` JSON payloads. */
const TURN_TRACE_MAX_BYTES = 512;

/**
 * What the app sends once per call, as UTF-8 JSON on topic `ferni.client_timing`
 * (reliable data message), all values epoch ms from the device clock:
 *
 *   { "tapAt": 1760000000000,            // the caller tapped to talk
 *     "roomConnectedAt": 1760000000600,  // the app joined the LiveKit room
 *     "agentAudioTrackAt": 1760000001200, // optional: Ferni's first audio track reached the app
 *     "firstAudioHeardAt": 1760000001700, // Ferni's first audio played on the device
 *     "platform": "ios" }                // optional: ios | android | web | mac
 *
 * Any field may be missing. Send it after firstAudioHeardAt is known; the agent
 * keeps the first valid message and ignores the rest. Non-numbers, values that
 * are not plausible epoch ms, payloads over 1 KB and out-of-order moments are
 * ignored, field by field.
 */
export interface ClientTiming {
  tapAt?: number;
  roomConnectedAt?: number;
  /** Ferni's first audio track reached the app (sent by web and iOS ClientTimingReporter). */
  agentAudioTrackAt?: number;
  firstAudioHeardAt?: number;
  platform?: string;
}

/**
 * Per-turn client timing on topic `ferni.turn_trace` (reliable data message, < 512B JSON).
 * All durations are strictly relative device-monotonic intervals (never raw device wall-clock
 * epochs) so device-vs-server clock skew can never produce negative or bogus durations.
 */
export interface TurnClientTiming {
  readonly v?: number;
  readonly turnSeq: number;
  readonly traceId?: string;
  readonly platform?: string;
  readonly micReleaseToAudioHeardMs: number;
  readonly agentTrackToFirstFrameMs?: number;
  readonly jitterBufferMs?: number;
  readonly audioUnderrunCount?: number;
}

/** Monotonic ms marks for one call. Missing marks leave their segments out. */
export interface TtfwMarks {
  /** (a) the job started on this agent process. */
  jobStart?: number;
  /** (b) the agent joined the room. */
  agentJoined?: number;
  /** (c) the caller joined (the agent's join when the caller was there first). */
  callerJoined?: number;
  /** (e) the opener's first text went to TTS. */
  openerText?: number;
  /** (d) the first TTS audio frame of the call. */
  firstAudio?: number;
  /** The TTS node's own start -> first audio, as the gateway reports it. */
  ttsFirstAudioMs?: number;
}

export interface TtfwRecord {
  /** First audio minus the later of agent join and caller join. */
  ttfwMs?: number;
  jobToAgentJoinMs?: number;
  agentJoinToCallerMs?: number;
  readyToOpenerTextMs?: number;
  openerTextToAudioMs?: number;
  ttsFirstAudioMs?: number;
  jobToFirstAudioMs?: number;
  clientTapToRoomMs?: number;
  clientTapToHeardMs?: number;
  clientRoomToHeardMs?: number;
  /** Room joined -> Ferni's first audio track, when the app sends agentAudioTrackAt. */
  clientRoomToAgentTrackMs?: number;
  /** Ferni's first audio track -> it played, when the app sends agentAudioTrackAt. */
  clientAgentTrackToHeardMs?: number;
}

/** Device moments before 2020 or after 2100 are not epoch ms. */
const MIN_EPOCH_MS = 1_577_836_800_000;
const MAX_EPOCH_MS = 4_102_444_800_000;
/** A client offset longer than this is a stale or broken clock, not a launch. */
const MAX_CLIENT_OFFSET_MS = 120_000;
const MAX_PAYLOAD_BYTES = 1024;
const PLATFORMS = new Set(['ios', 'android', 'web', 'mac', 'phone']);

function span(from: number | undefined, to: number | undefined): number | undefined {
  if (from === undefined || to === undefined) return undefined;
  const ms = Math.round(to - from);
  return Number.isFinite(ms) ? ms : undefined;
}

function clientSpan(from: number | undefined, to: number | undefined): number | undefined {
  const ms = span(from, to);
  return ms !== undefined && ms >= 0 && ms <= MAX_CLIENT_OFFSET_MS ? ms : undefined;
}

/** The line's fields. A segment whose ends are not both known is left out, never NaN. */
export function computeTtfwRecord(marks: TtfwMarks, client?: ClientTiming): TtfwRecord {
  const { jobStart, agentJoined, callerJoined, openerText, firstAudio } = marks;
  const ready =
    agentJoined !== undefined && callerJoined !== undefined
      ? Math.max(agentJoined, callerJoined)
      : undefined;
  const fields: TtfwRecord = {
    ttfwMs: span(ready, firstAudio),
    jobToAgentJoinMs: span(jobStart, agentJoined),
    agentJoinToCallerMs: span(agentJoined, callerJoined),
    readyToOpenerTextMs: span(ready, openerText),
    openerTextToAudioMs: span(openerText, firstAudio),
    ttsFirstAudioMs: marks.ttsFirstAudioMs,
    jobToFirstAudioMs: span(jobStart, firstAudio),
    clientTapToRoomMs: clientSpan(client?.tapAt, client?.roomConnectedAt),
    clientTapToHeardMs: clientSpan(client?.tapAt, client?.firstAudioHeardAt),
    clientRoomToHeardMs: clientSpan(client?.roomConnectedAt, client?.firstAudioHeardAt),
    clientRoomToAgentTrackMs: clientSpan(client?.roomConnectedAt, client?.agentAudioTrackAt),
    clientAgentTrackToHeardMs: clientSpan(client?.agentAudioTrackAt, client?.firstAudioHeardAt),
  };
  return Object.fromEntries(
    Object.entries(fields).filter(([, ms]) => typeof ms === 'number' && Number.isFinite(ms))
  ) as TtfwRecord;
}

const MOMENTS = ['tapAt', 'roomConnectedAt', 'agentAudioTrackAt', 'firstAudioHeardAt'] as const;

const isEpochMs = (v: unknown): v is number =>
  typeof v === 'number' && v >= MIN_EPOCH_MS && v <= MAX_EPOCH_MS;

/** A platform name from the allow-list, or undefined. Never free text. */
export function knownPlatform(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const v = value.trim().toLowerCase();
  return PLATFORMS.has(v) ? v : undefined;
}

/**
 * The app's timing message, validated; null for anything unusable. Never
 * throws: a malformed payload is the sender's bug, reported in `error`.
 */
export function parseClientTiming(payload: Uint8Array): {
  timing: ClientTiming | null;
  error?: string;
} {
  if (payload.byteLength === 0 || payload.byteLength > MAX_PAYLOAD_BYTES) {
    return { timing: null, error: `payload size ${payload.byteLength}` };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder().decode(payload));
  } catch (error: unknown) {
    return { timing: null, error: `not JSON: ${String(error)}` };
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { timing: null, error: 'not an object' };
  }
  const obj = raw as Record<string, unknown>;
  const timing: ClientTiming = {};
  for (const key of MOMENTS) {
    const v = obj[key];
    if (isEpochMs(v)) timing[key] = v;
  }
  if (Object.keys(timing).length === 0) return { timing: null, error: 'no usable moments' };
  const platform = knownPlatform(obj.platform);
  if (platform) timing.platform = platform;
  return { timing };
}

export interface ParticipantLike {
  identity?: string;
  kind?: ParticipantKind;
  attributes?: Record<string, string>;
}

/** 'phone' for a SIP caller, else an allow-listed `platform` attribute, else undefined. */
export function platformOf(participant: ParticipantLike): string | undefined {
  if (participant.kind === ParticipantKind.SIP) return 'phone';
  return knownPlatform(participant.attributes?.platform);
}

const MAX_TURN_OFFSET_MS = 60_000;
const MAX_TURN_SEQ = 10_000;
const MAX_UNDERRUN_COUNT = 100_000;
const TRACE_ID_HEX = /^[0-9a-f]{32}$/;
const ALL_ZERO_TRACE = '00000000000000000000000000000000';

function parseBoundedOffset(value: unknown, field: string): { ms?: number; error?: string } {
  if (value === undefined) return {};
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return { error: `invalid ${field}` };
  }
  if (value > MAX_TURN_OFFSET_MS) return { error: `${field} exceeds ceiling` };
  return { ms: Math.round(value) };
}

/** Stages reported in the glass-to-glass turn waterfall histogram. */
export const WATERFALL_STAGES = [
  'client_uplink_est_ms',
  'rust_dsp_ms',
  'vad_eot_ms',
  'stt_ms',
  'llm_ttft_ms',
  'tts_ttfb_ms',
  'client_playout_ms',
  'glass_to_glass_ms',
] as const;

export type WaterfallStage = (typeof WATERFALL_STAGES)[number];

export interface ServerTurnTiming {
  readonly sessionId: string;
  readonly turnSeq: number;
  readonly traceId?: string;
  readonly parentSpanId?: string;
  readonly platform?: string;
  readonly rustDspPreSttMs?: number;
  readonly vadEotMs?: number;
  readonly sttMs?: number;
  readonly llmTtftMs?: number;
  readonly ttsTtfbMs?: number;
  readonly rustDspPostTtsMs?: number;
  readonly livekitWirePushMs?: number;
}

export interface CorrelatedTurnWaterfall {
  readonly turnSeq: number;
  readonly traceId?: string;
  readonly platform?: string;
  readonly client_uplink_est_ms: number;
  readonly rust_dsp_ms: number;
  readonly vad_eot_ms: number;
  readonly stt_ms: number;
  readonly llm_ttft_ms: number;
  readonly tts_ttfb_ms: number;
  readonly client_playout_ms: number;
  readonly glass_to_glass_ms: number;
  readonly jitterBufferMs?: number;
  readonly audioUnderrunCount?: number;
}

interface PercentileSummary {
  readonly count: number;
  readonly p50: number;
  readonly p95: number;
  readonly p99: number;
}

export type WaterfallHistogram = Readonly<Record<WaterfallStage, PercentileSummary>>;

const nonNegMs = (v: number | undefined): number =>
  v !== undefined && Number.isFinite(v) && v >= 0 ? Math.round(v) : 0;

/** Create empty per-stage sample buckets for glass-to-glass waterfall histograms. */
export function emptyWaterfallSamples(): Record<WaterfallStage, number[]> {
  return {
    client_uplink_est_ms: [],
    rust_dsp_ms: [],
    vad_eot_ms: [],
    stt_ms: [],
    llm_ttft_ms: [],
    tts_ttfb_ms: [],
    client_playout_ms: [],
    glass_to_glass_ms: [],
  };
}

function summarizeStage(samples: readonly number[]): PercentileSummary {
  const n = samples.length;
  if (n === 0) return { count: 0, p50: 0, p95: 0, p99: 0 };
  const s = [...samples].sort((a, b) => a - b);
  const at = (p: number): number =>
    s[Math.min(n - 1, Math.max(0, Math.ceil((p / 100) * n) - 1))] ?? 0;
  return { count: n, p50: at(50), p95: at(95), p99: at(99) };
}

/** Summarize p50/p95/p99 across all 8 glass-to-glass waterfall stages. */
export function summarizeWaterfallHistogram(
  s: Readonly<Record<WaterfallStage, readonly number[]>>
): WaterfallHistogram {
  return {
    client_uplink_est_ms: summarizeStage(s.client_uplink_est_ms),
    rust_dsp_ms: summarizeStage(s.rust_dsp_ms),
    vad_eot_ms: summarizeStage(s.vad_eot_ms),
    stt_ms: summarizeStage(s.stt_ms),
    llm_ttft_ms: summarizeStage(s.llm_ttft_ms),
    tts_ttfb_ms: summarizeStage(s.tts_ttfb_ms),
    client_playout_ms: summarizeStage(s.client_playout_ms),
    glass_to_glass_ms: summarizeStage(s.glass_to_glass_ms),
  };
}

/** Compute an 8-stage glass-to-glass waterfall from server spans and client monotonic offsets. */
export function buildTurnWaterfall(
  turnSeq: number,
  server: ServerTurnTiming,
  client: TurnClientTiming,
  traceId?: string
): CorrelatedTurnWaterfall {
  const rust = nonNegMs(server.rustDspPreSttMs) + nonNegMs(server.rustDspPostTtsMs);
  const vad = nonNegMs(server.vadEotMs);
  const stt = nonNegMs(server.sttMs);
  const llm = nonNegMs(server.llmTtftMs);
  const tts = nonNegMs(server.ttsTtfbMs);
  const playout = nonNegMs(client.agentTrackToFirstFrameMs ?? client.jitterBufferMs);
  const g2g = nonNegMs(client.micReleaseToAudioHeardMs);
  const uplink = Math.max(
    0,
    g2g - (rust + vad + stt + llm + tts + nonNegMs(server.livekitWirePushMs)) - playout
  );
  const platform = knownPlatform(client.platform) ?? knownPlatform(server.platform);
  return {
    turnSeq,
    ...(traceId ? { traceId } : {}),
    ...(platform ? { platform } : {}),
    client_uplink_est_ms: uplink,
    rust_dsp_ms: rust,
    vad_eot_ms: vad,
    stt_ms: stt,
    llm_ttft_ms: llm,
    tts_ttfb_ms: tts,
    client_playout_ms: playout,
    glass_to_glass_ms: g2g,
    ...(client.jitterBufferMs !== undefined ? { jitterBufferMs: client.jitterBufferMs } : {}),
    ...(client.audioUnderrunCount !== undefined
      ? { audioUnderrunCount: client.audioUnderrunCount }
      : {}),
  };
}

/** Validate a per-turn `ferni.turn_trace` payload (< 512B JSON, relative monotonic offsets). */
export function parseTurnClientTiming(payload: Uint8Array): {
  timing: TurnClientTiming | null;
  error?: string;
} {
  if (payload.byteLength === 0 || payload.byteLength > TURN_TRACE_MAX_BYTES) {
    return { timing: null, error: `payload size ${payload.byteLength}` };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder().decode(payload));
  } catch (error: unknown) {
    return { timing: null, error: `not JSON: ${String(error)}` };
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { timing: null, error: 'not an object' };
  }
  const obj = raw as Record<string, unknown>;
  if (obj.v !== undefined && obj.v !== TURN_TRACE_VERSION)
    return { timing: null, error: 'unsupported version' };
  const seq = obj.turnSeq;
  if (typeof seq !== 'number' || !Number.isInteger(seq) || seq < 1 || seq > MAX_TURN_SEQ) {
    return { timing: null, error: 'invalid turnSeq' };
  }
  const g2g = parseBoundedOffset(obj.micReleaseToAudioHeardMs, 'micReleaseToAudioHeardMs');
  if (g2g.error || g2g.ms === undefined)
    return { timing: null, error: g2g.error ?? 'missing micReleaseToAudioHeardMs' };
  const track = parseBoundedOffset(obj.agentTrackToFirstFrameMs, 'agentTrackToFirstFrameMs');
  if (track.error) return { timing: null, error: track.error };
  const jitter = parseBoundedOffset(obj.jitterBufferMs, 'jitterBufferMs');
  if (jitter.error) return { timing: null, error: jitter.error };
  const u = obj.audioUnderrunCount;
  if (
    u !== undefined &&
    (typeof u !== 'number' || !Number.isInteger(u) || u < 0 || u > MAX_UNDERRUN_COUNT)
  ) {
    return { timing: null, error: 'invalid audioUnderrunCount' };
  }
  const traceRaw = typeof obj.traceId === 'string' ? obj.traceId.trim().toLowerCase() : undefined;
  const traceId =
    traceRaw && TRACE_ID_HEX.test(traceRaw) && traceRaw !== ALL_ZERO_TRACE ? traceRaw : undefined;
  const platform = knownPlatform(obj.platform);
  return {
    timing: {
      ...(obj.v === TURN_TRACE_VERSION ? { v: TURN_TRACE_VERSION } : {}),
      turnSeq: seq,
      ...(traceId !== undefined ? { traceId } : {}),
      ...(platform !== undefined ? { platform } : {}),
      micReleaseToAudioHeardMs: g2g.ms,
      ...(track.ms !== undefined ? { agentTrackToFirstFrameMs: track.ms } : {}),
      ...(jitter.ms !== undefined ? { jitterBufferMs: jitter.ms } : {}),
      ...(typeof u === 'number' ? { audioUnderrunCount: u } : {}),
    },
  };
}
