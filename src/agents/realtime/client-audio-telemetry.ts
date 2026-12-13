/**
 * LiveKit Client Physical Audio Telemetry & Closed-Loop Entrainment Coordinator
 * (`VOCAL_ENTRAINMENT`, off by default).
 *
 * Consumes lightweight client-to-agent telemetry over LiveKit lossy Data Channels (10-20 Hz)
 * and WebRTC transport stats, translating physical device/network reality into low-level
 * Rust audio tuning:
 * - `audioRoute`: `airpods | headset | handset | speakerphone | car_bluetooth`
 *   -> tunes Rust sub-band AEC aggression & barge-in sensitivity immediately
 * - `webrtcRttMs` / `jitterMs` / `packetLossPct`
 *   -> computes bounded endpointing grace so cellular lag never triggers premature talk-over
 * - Closed-loop vocal entrainment (`tempoRatio`, `gainTrimDb`, `warmthShelfDb`)
 *   -> gently settles Ferni's loudness and pace into the caller's acoustic space.
 *
 * @module agents/realtime/client-audio-telemetry
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'ClientAudioTelemetry' });

export const CLIENT_AUDIO_TELEMETRY_TOPIC = 'ferni.audio_telemetry';

export function vocalEntrainmentOn(env: Env = process.env): boolean {
  return flagOn('VOCAL_ENTRAINMENT', env);
}

export function airpodsHeadMotionOn(env: Env = process.env): boolean {
  return flagOn('AIRPODS_HEAD_MOTION', env);
}

export type HeadGestureCue = 'neutral' | 'nod' | 'shake' | 'turned_away' | 'tilt_thinking';

export type ClientAudioRoute =
  'airpods' | 'headset' | 'handset' | 'speakerphone' | 'car_bluetooth' | 'unknown';

export interface ClientAudioTelemetryPacket {
  readonly type: 'client_audio_telemetry';
  readonly audioRoute?: ClientAudioRoute;
  readonly osAecActive?: boolean;
  readonly micMuted?: boolean;
  readonly webrtcRttMs?: number;
  readonly jitterMs?: number;
  readonly packetLossPct?: number;
  readonly headGesture?: HeadGestureCue;
  readonly headYawDeg?: number;
  readonly timestampMs?: number;
}

export interface AudioRouteTuning {
  readonly route: ClientAudioRoute;
  /** Rust SubbandAec aggression multiplier (0.55 = AirPods/headset, 1.35 = speakerphone) */
  readonly aecAggression: number;
  /** Suggested barge-in minimum speech duration (ms) */
  readonly bargeInMinSpeechMs: number;
  /** Suggested WebRTC network-lag grace added to endpointing (ms) */
  readonly networkEndpointingBonusMs: number;
  readonly micMuted: boolean;
  readonly webrtcRttMs: number;
  readonly jitterMs: number;
  readonly packetLossPct: number;
  /** Active AirPods 6-DOF head gesture cue (when AIRPODS_HEAD_MOTION is enabled) */
  readonly headGesture: HeadGestureCue;
  /** Absolute head yaw deflection (deg) for overlap-arbiter spatialAngleDeg side-talk gate */
  readonly spatialAngleDeg: number;
  /** Extra thinking-pause grace (ms) when caller tilts head while thinking */
  readonly thinkingHoldBonusMs: number;
  /** True when caller shakes head while Ferni is speaking (gentle yield/duck signal) */
  readonly silentDisagreement: boolean;
}

const VALID_GESTURES = new Set<HeadGestureCue>([
  'neutral',
  'nod',
  'shake',
  'turned_away',
  'tilt_thinking',
]);

const VALID_ROUTES = new Set<ClientAudioRoute>([
  'airpods',
  'headset',
  'handset',
  'speakerphone',
  'car_bluetooth',
  'unknown',
]);

function clampFinite(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function optionalClamped(value: unknown, min: number, max: number): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return Math.min(max, Math.max(min, value));
}

/** Parse and validate an untrusted LiveKit data-channel packet. Returns null if unrelated. */
export function parseClientAudioTelemetry(raw: unknown): ClientAudioTelemetryPacket | null {
  if (raw === null || raw === undefined || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (obj.type !== 'client_audio_telemetry') return null;

  const routeRaw = typeof obj.audioRoute === 'string' ? obj.audioRoute.toLowerCase() : 'unknown';
  const audioRoute: ClientAudioRoute = VALID_ROUTES.has(routeRaw as ClientAudioRoute)
    ? (routeRaw as ClientAudioRoute)
    : 'unknown';

  const gestureRaw =
    typeof obj.headGesture === 'string' ? obj.headGesture.toLowerCase() : undefined;
  const headGesture =
    gestureRaw && VALID_GESTURES.has(gestureRaw as HeadGestureCue)
      ? (gestureRaw as HeadGestureCue)
      : undefined;

  return {
    type: 'client_audio_telemetry',
    audioRoute,
    osAecActive: typeof obj.osAecActive === 'boolean' ? obj.osAecActive : undefined,
    micMuted: typeof obj.micMuted === 'boolean' ? obj.micMuted : undefined,
    webrtcRttMs: optionalClamped(obj.webrtcRttMs, 0, 2000),
    jitterMs: optionalClamped(obj.jitterMs, 0, 500),
    packetLossPct: optionalClamped(obj.packetLossPct, 0, 100),
    headGesture,
    headYawDeg: optionalClamped(obj.headYawDeg, -180, 180),
    timestampMs:
      typeof obj.timestampMs === 'number' && Number.isFinite(obj.timestampMs)
        ? obj.timestampMs
        : undefined,
  };
}

function routeAcousticProfile(
  route: ClientAudioRoute,
  osAec: boolean
): { aecAggression: number; bargeInMinSpeechMs: number } {
  switch (route) {
    case 'airpods':
    case 'headset':
      return { aecAggression: osAec ? 0.55 : 0.7, bargeInMinSpeechMs: 150 };
    case 'handset':
      return { aecAggression: osAec ? 0.9 : 1.1, bargeInMinSpeechMs: 240 };
    case 'speakerphone':
      return { aecAggression: osAec ? 1.25 : 1.45, bargeInMinSpeechMs: 420 };
    case 'car_bluetooth':
      return { aecAggression: 1.4, bargeInMinSpeechMs: 480 };
    default:
      return { aecAggression: osAec ? 1.0 : 1.15, bargeInMinSpeechMs: 260 };
  }
}

/** Compute deterministic low-level audio & endpointing tuning from physical telemetry. */
export function computeRouteTuning(packet: ClientAudioTelemetryPacket): AudioRouteTuning {
  const route = packet.audioRoute ?? 'unknown';
  const { aecAggression, bargeInMinSpeechMs } = routeAcousticProfile(
    route,
    packet.osAecActive ?? true
  );

  const rttMs = clampFinite(packet.webrtcRttMs, 0, 0, 2000);
  const jitterMs = clampFinite(packet.jitterMs, 0, 0, 500);
  const packetLossPct = clampFinite(packet.packetLossPct, 0, 0, 100);

  // Add bounded patience bonus when cellular RTT/jitter/loss spikes
  const rttBonus = Math.max(0, rttMs - 120) * 0.55;
  const jitterBonus = Math.max(0, jitterMs - 20) * 1.5;
  const lossBonus = packetLossPct > 2 ? Math.min(180, packetLossPct * 18) : 0;
  const networkEndpointingBonusMs = Math.round(
    Math.min(500, Math.max(0, rttBonus + jitterBonus + lossBonus))
  );

  const headGesture: HeadGestureCue = packet.headGesture ?? 'neutral';
  const rawYaw = Math.abs(clampFinite(packet.headYawDeg, 0, -180, 180));
  const spatialAngleDeg = headGesture === 'turned_away' ? Math.max(48, rawYaw) : rawYaw;
  const thinkingHoldBonusMs = headGesture === 'tilt_thinking' ? 600 : 0;
  const silentDisagreement = headGesture === 'shake';

  return {
    route,
    aecAggression,
    bargeInMinSpeechMs,
    networkEndpointingBonusMs,
    micMuted: packet.micMuted ?? false,
    webrtcRttMs: rttMs,
    jitterMs,
    packetLossPct,
    headGesture,
    spatialAngleDeg,
    thinkingHoldBonusMs,
    silentDisagreement,
  };
}

export interface TelemetryTuningTargets {
  readonly setAecAggression?: (aggression: number) => void;
  readonly onTuningUpdated?: (tuning: AudioRouteTuning) => void;
}

/**
 * Session-scoped coordinator that receives LiveKit data-channel packets and pushes
 * live physical route/network tuning into the Rust AEC and EOT engines.
 */
export class ClientAudioTelemetryCoordinator {
  private current: AudioRouteTuning = computeRouteTuning({
    type: 'client_audio_telemetry',
    audioRoute: 'unknown',
  });
  private readonly targets: TelemetryTuningTargets;

  constructor(targets: TelemetryTuningTargets = {}) {
    this.targets = targets;
  }

  /** Ingest raw decoded JSON payload from a LiveKit data channel message. */
  ingestDataPayload(payload: unknown): AudioRouteTuning | null {
    const packet = parseClientAudioTelemetry(payload);
    if (!packet) return null;

    const prevRoute = this.current.route;
    const next = computeRouteTuning(packet);
    this.current = next;

    this.targets.setAecAggression?.(next.aecAggression);
    this.targets.onTuningUpdated?.(next);

    if (prevRoute !== next.route) {
      log.info(
        {
          audioRoute: next.route,
          aecAggression: next.aecAggression,
          networkEndpointingBonusMs: next.networkEndpointingBonusMs,
        },
        'Client audio route updated'
      );
    }

    return next;
  }

  getCurrentTuning(): AudioRouteTuning {
    return this.current;
  }
}

export interface DataChannelRoomLike {
  on: (
    event: 'dataReceived',
    listener: (payload: Uint8Array, participant?: unknown, kind?: unknown, topic?: string) => void
  ) => void;
  off: (
    event: 'dataReceived',
    listener: (payload: Uint8Array, participant?: unknown, kind?: unknown, topic?: string) => void
  ) => void;
}

/**
 * Subscribe to lossy `ferni.audio_telemetry` data packets on a LiveKit Room and forward
 * decoded payloads into a `HumanAudioPlane` or `ClientAudioTelemetryCoordinator`.
 */
export function attachClientAudioTelemetryReceiver(
  room: DataChannelRoomLike,
  onPayload: (payload: unknown) => void
): () => void {
  const decoder = new TextDecoder();
  const onData = (
    payload: Uint8Array,
    _participant?: unknown,
    _kind?: unknown,
    topic?: string
  ): void => {
    if (topic !== CLIENT_AUDIO_TELEMETRY_TOPIC) return;
    try {
      const parsed: unknown = JSON.parse(decoder.decode(payload));
      onPayload(parsed);
    } catch {
      // Drop malformed lossy packets silently
    }
  };
  room.on('dataReceived', onData);
  return () => {
    room.off('dataReceived', onData);
  };
}
