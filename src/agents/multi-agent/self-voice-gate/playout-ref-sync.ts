/**
 * Playout-clock-synchronized 16 kHz reference audio feeder for Rust `SubbandAec`.
 *
 * Cartesia Sonic-3.6 generates TTS 5x-10x faster than real time into `AudioSource`'s
 * playout buffer. Pushing outbound frames at capture time desynchronizes `SubbandAec`'s
 * 800 ms bulk-lag ring from real-time speakerphone playout by 1-4 seconds.
 *
 * Instead, once `tapAudioSource` records each frame into `RefRing` at its scheduled
 * playout time (`Math.max(queueEnd, now)`), `pushPlayoutReferenceForMicFrame` reads the
 * exact 1x real-time 16 kHz mono slice (room TTS + backchannel clips) aligned to the
 * inbound mic frame's `MediaClock` timestamp so `SubbandAec` stays sample-locked across
 * long replies, inter-turn pauses, and 150-400 ms post-speech speakerphone echo tails.
 *
 * @module agents/multi-agent/self-voice-gate/playout-ref-sync
 */
import { AudioFrame } from '@livekit/rtc-node';
import { getSessionMediaPlaneClient } from '../frontier-voice-runtime.js';
import type { HumanAudioPlane } from '../human-audio-plane.js';
import type { RefRing } from './reference-tap.js';

const REF_SAMPLE_RATE = 16_000;
const playoutClockPlanes = new WeakSet<object>();

/** Mark a `HumanAudioPlane` as receiving 1x playout-clock-aligned reference PCM from `RefRing`. */
export function markPlayoutClockRefActive(plane: object): void {
  playoutClockPlanes.add(plane);
}

/** True when `RefRing` (not bursty TTS `captureFrame`) is feeding `plane.pushReferenceFrame`. */
export function isPlayoutClockRefActive(plane: object): boolean {
  return playoutClockPlanes.has(plane);
}

/** Mix scheduled room + clip 16 kHz mono PCM for `[startMs, startMs + sampleCount / 16 ms)`. */
export function buildPlayoutReferenceFrame(
  room: RefRing,
  clip: RefRing,
  startMs: number,
  sampleCount: number
): AudioFrame {
  const n = Math.max(1, sampleCount);
  const roomPcm = room.readPcm(startMs, n);
  const clipPcm = clip.readPcm(startMs, n);
  const mixed = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    const sum = (roomPcm[i] ?? 0) + (clipPcm[i] ?? 0);
    mixed[i] = sum > 32767 ? 32767 : sum < -32768 ? -32768 : sum;
  }
  return new AudioFrame(mixed, REF_SAMPLE_RATE, 1, n);
}

/** Push the exact 1x playout-aligned 16 kHz reference frame corresponding to `micFrame`. */
export function pushPlayoutReferenceForMicFrame(
  plane: HumanAudioPlane,
  room: RefRing,
  clip: RefRing,
  micStartMs: number,
  micFrame: AudioFrame
): void {
  if (!isPlayoutClockRefActive(plane) || !(micFrame.sampleRate > 0)) return;
  const sampleCount = Math.max(
    1,
    Math.round((micFrame.samplesPerChannel * REF_SAMPLE_RATE) / micFrame.sampleRate)
  );
  plane.pushReferenceFrame(buildPlayoutReferenceFrame(room, clip, micStartMs, sampleCount));
}

/** Frame RMS level in dBFS (`-96` for silence). */
export function frameRmsDb(samples: Int16Array): number {
  if (samples.length === 0) return -96;
  let sumSq = 0;
  for (const sample of samples) {
    const s = sample / 32768;
    sumSq += s * s;
  }
  const rms = Math.sqrt(sumSq / samples.length);
  return rms > 1e-5 ? 20 * Math.log10(rms) : -96;
}

/** True 16 kHz-band-limited zero-crossing rate for both 16 kHz and 48 kHz WebRTC mic frames. */
export function frameZcr(samples: Int16Array, sampleRate = 16_000): number {
  if (samples.length < 2) return 0;
  const effectiveSr = sampleRate > 0 ? sampleRate : 16_000;
  const step = effectiveSr > 20_000 ? Math.max(1, Math.round(effectiveSr / 16_000)) : 1;
  const decimatedLen = Math.floor(samples.length / step);
  if (decimatedLen < 2) return 0;
  let crossings = 0;
  let prev = 0;
  for (let i = 0; i < decimatedLen; i++) {
    let sum = 0;
    const base = i * step;
    for (let k = 0; k < step; k++) sum += samples[base + k] ?? 0;
    if (i > 0 && prev >= 0 !== sum >= 0) crossings += 1;
    prev = sum;
  }
  return crossings / (decimatedLen - 1);
}

/** Forward cleaned 16 kHz mic PCM and prosodic features to the Rust media-plane sidecar if active. */
export function forwardMicToSidecar(
  sessionId: string | undefined,
  report: {
    readonly cleanedPcm: Int16Array;
    readonly terminalF0SlopeHzPerS: number;
    readonly energyTrendDbPerS: number;
    readonly finalSyllableLengthening: number;
    readonly hasTrailingInhale: boolean;
  } | null
): void {
  const sidecar = sessionId ? getSessionMediaPlaneClient(sessionId) : null;
  if (!sidecar || !report) return;
  void sidecar
    .pushMicPcm(report.cleanedPcm, {
      terminalF0SlopeHzPerS: report.terminalF0SlopeHzPerS,
      energyTrendDbPerS: report.energyTrendDbPerS,
      finalSyllableLengthening: report.finalSyllableLengthening,
      hasTrailingInhale: report.hasTrailingInhale,
    })
    .catch(() => {});
}
