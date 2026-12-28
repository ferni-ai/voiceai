/**
 * Client Audio Telemetry Emitter (Web)
 *
 * Publishes lightweight physical audio-route & WebRTC transport telemetry to the voice
 * agent on LiveKit lossy data topic `ferni.audio_telemetry` (no device IDs, no raw labels,
 * no PII — only route enum + numeric RTT/jitter/packet-loss + boolean AEC/mute flags).
 *
 * The agent's Rust low-level audio plane (`client-audio-telemetry.ts`) uses this to:
 * - Tune sub-band AEC aggression immediately (`airpods`/`headset` vs `speakerphone`/`car_bluetooth`)
 * - Add bounded endpointing grace when cellular/Wi-Fi WebRTC RTT or jitter spikes.
 */

import { createLogger } from '../utils/logger.js';

const log = createLogger('AudioTelemetry');

export const CLIENT_AUDIO_TELEMETRY_TOPIC = 'ferni.audio_telemetry';

export type WebAudioRoute =
  | 'airpods'
  | 'headset'
  | 'handset'
  | 'speakerphone'
  | 'car_bluetooth'
  | 'unknown';

export interface WebAudioTelemetryPayload {
  readonly type: 'client_audio_telemetry';
  readonly audioRoute: WebAudioRoute;
  readonly osAecActive: boolean;
  readonly micMuted: boolean;
  readonly webrtcRttMs?: number;
  readonly jitterMs?: number;
  readonly packetLossPct?: number;
  readonly timestampMs: number;
}

export interface TelemetryPublishRoom {
  readonly localParticipant?: {
    publishData(
      data: Uint8Array,
      options?: { reliable?: boolean; topic?: string }
    ): Promise<void>;
  };
}

/** Classify a browser MediaDeviceInfo label into a coarse physical route enum (never sent raw). */
export function classifyAudioDeviceLabel(label: string | undefined): WebAudioRoute {
  if (!label) return 'unknown';
  const lower = label.toLowerCase();
  if (/\b(?:airpods|beats|earbuds|galaxy buds|pixel buds)\b/.test(lower)) return 'airpods';
  if (/\b(?:carplay|hands-free|hfp|car audio|ford sync|tesla|bmw|mercedes|toyota|honda)\b/.test(lower)) {
    return 'car_bluetooth';
  }
  if (/\b(?:headset|headphone|wh-1000|bose|jabra|plantronics|poly|sony|sennheiser|usb audio|earphone)\b/.test(lower)) {
    return 'headset';
  }
  if (/\b(?:speakerphone|macbook|built-in|internal|speakers|realtek|studio display)\b/.test(lower)) {
    return 'speakerphone';
  }
  return 'unknown';
}

export interface WebRtcStatsSample {
  readonly rttMs?: number;
  readonly jitterMs?: number;
  readonly packetLossPct?: number;
}

/** Extract RTT (ms), jitter (ms), and packet loss (%) from a standard RTCStatsReport. */
export function extractWebRtcStats(
  report: Iterable<Record<string, unknown>>
): WebRtcStatsSample {
  let rttMs: number | undefined;
  let jitterMs: number | undefined;
  let packetLossPct: number | undefined;

  for (const stat of report) {
    const type = stat.type;
    if (type === 'candidate-pair' && stat.state === 'succeeded') {
      const rttSec = stat.currentRoundTripTime;
      if (typeof rttSec === 'number' && Number.isFinite(rttSec) && rttSec >= 0) {
        rttMs = Math.round(rttSec * 1000);
      }
    }
    if (type === 'remote-inbound-rtp' && stat.kind === 'audio') {
      const rttSec = stat.roundTripTime;
      if (rttMs === undefined && typeof rttSec === 'number' && Number.isFinite(rttSec)) {
        rttMs = Math.round(rttSec * 1000);
      }
      const jitSec = stat.jitter;
      if (typeof jitSec === 'number' && Number.isFinite(jitSec) && jitSec >= 0) {
        jitterMs = Math.round(jitSec * 1000);
      }
      const fracLost = stat.fractionLost;
      if (typeof fracLost === 'number' && Number.isFinite(fracLost) && fracLost >= 0) {
        packetLossPct = Math.round(fracLost * 1000) / 10;
      }
    }
  }

  return { rttMs, jitterMs, packetLossPct };
}

export function encodeWebAudioTelemetry(payload: WebAudioTelemetryPayload): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(payload));
}

export interface AudioTelemetryEmitterOptions {
  readonly intervalMs?: number;
  readonly getRoute?: () => Promise<WebAudioRoute> | WebAudioRoute;
  readonly getOsAecActive?: () => boolean;
  readonly getMicMuted?: () => boolean;
  readonly getWebRtcStats?: () => Promise<WebRtcStatsSample | null>;
}

/**
 * Starts periodic + on-demand lossy telemetry publishing to the LiveKit room.
 * Returns a cleanup function that stops the timer.
 */
export function startWebAudioTelemetry(
  room: TelemetryPublishRoom,
  options: AudioTelemetryEmitterOptions = {}
): { sendNow: () => Promise<void>; stop: () => void } {
  const intervalMs = Math.max(500, options.intervalMs ?? 2000);
  let stopped = false;

  const detectRoute = async (): Promise<WebAudioRoute> => {
    if (options.getRoute) return options.getRoute();
    try {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
        return 'unknown';
      }
      const devices = await navigator.mediaDevices.enumerateDevices();
      const output =
        devices.find((d) => d.kind === 'audiooutput' && d.deviceId === 'default') ??
        devices.find((d) => d.kind === 'audiooutput' && Boolean(d.label));
      return classifyAudioDeviceLabel(output?.label);
    } catch {
      return 'unknown';
    }
  };

  const sendNow = async (): Promise<void> => {
    if (stopped || !room.localParticipant) return;
    try {
      const [audioRoute, stats] = await Promise.all([
        detectRoute(),
        options.getWebRtcStats ? options.getWebRtcStats().catch(() => null) : Promise.resolve(null),
      ]);
      const payload: WebAudioTelemetryPayload = {
        type: 'client_audio_telemetry',
        audioRoute,
        osAecActive: options.getOsAecActive ? options.getOsAecActive() : true,
        micMuted: options.getMicMuted ? options.getMicMuted() : false,
        ...(stats?.rttMs !== undefined ? { webrtcRttMs: stats.rttMs } : {}),
        ...(stats?.jitterMs !== undefined ? { jitterMs: stats.jitterMs } : {}),
        ...(stats?.packetLossPct !== undefined ? { packetLossPct: stats.packetLossPct } : {}),
        timestampMs: Date.now(),
      };
      await room.localParticipant.publishData(encodeWebAudioTelemetry(payload), {
        reliable: false,
        topic: CLIENT_AUDIO_TELEMETRY_TOPIC,
      });
    } catch (error) {
      log.debug('Audio telemetry publish skipped', { error: String(error) });
    }
  };

  const timer = setInterval(() => {
    void sendNow();
  }, intervalMs);

  // Send initial route immediately on connect
  void sendNow();

  return {
    sendNow,
    stop: () => {
      stopped = true;
      clearInterval(timer);
    },
  };
}
