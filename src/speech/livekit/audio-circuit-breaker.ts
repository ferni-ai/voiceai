/**
 * Track-Level LiveKit Output-Track Audio Circuit Breaker (<100ms SLA).
 *
 * Wraps a LiveKit audio output track port (structural interface — zero vendor
 * imports in L3) and enforces two hard safety invariants on crisis trip or
 * mid-call governor disconnect:
 * 1. Synchronous zero-frame-leak latch: once `trip()` begins, zero outgoing
 *    PCM frames can ever reach `track.captureFrame()`.
 * 2. Hard-mute + buffer flush under the 100ms p99 SLA, followed by splicing
 *    the byte-identical scripted 988 response onto the safe fallback path.
 *
 * @module speech/livekit/audio-circuit-breaker
 */

import { performance } from 'node:perf_hooks';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'AudioCircuitBreaker' });

/** Hard p99 mute latency SLA in milliseconds. */
export const AUDIO_CIRCUIT_BREAKER_SLA_MS = 100;

/** Minimal PCM audio frame contract matching LiveKit AudioFrame. */
export interface AudioFrameLike {
  readonly data: Int16Array;
  readonly sampleRate: number;
  readonly channels: number;
  readonly samplesPerChannel: number;
}

/** Structural port for a LiveKit output audio track / audio source. */
export interface LiveKitOutputTrackPort {
  /** Forward one PCM frame to the outbound audio track. */
  captureFrame(frame: AudioFrameLike): Promise<void> | void;
  /** Immediately hard-mute the outbound audio track. */
  mute(): Promise<void> | void;
  /** Flush any buffered frames queued for playout. */
  clearBuffer?(): Promise<void> | void;
}

export type CircuitBreakerTripReason =
  'crisis_confirmed' | 'governor_disconnected' | 'governor_unhealthy';

export interface CircuitBreakerTripReceipt {
  readonly tripped: boolean;
  readonly reason: CircuitBreakerTripReason;
  readonly muteLatencyMs: number;
  readonly slaBreached: boolean;
  readonly framesDroppedAfterTrip: number;
  readonly splicedScript: string | null;
}

export interface AudioCircuitBreakerOptions {
  readonly sessionId: string;
  readonly track: LiveKitOutputTrackPort;
  /** Invoked after hard-mute completes to play the scripted 988 response. */
  readonly onSpliceScript?: (script: string) => Promise<void> | void;
  /** Optional clock override for deterministic tests. */
  readonly nowMs?: () => number;
}

export class AudioCircuitBreaker {
  private readonly sessionId: string;
  private readonly track: LiveKitOutputTrackPort;
  private readonly onSpliceScript?: (script: string) => Promise<void> | void;
  private readonly nowMs: () => number;

  private tripped = false;
  private tripReceipt: CircuitBreakerTripReceipt | null = null;
  private tripInFlight: Promise<CircuitBreakerTripReceipt> | null = null;
  private framesForwarded = 0;
  private framesDroppedAfterTrip = 0;

  constructor(options: AudioCircuitBreakerOptions) {
    this.sessionId = options.sessionId;
    this.track = options.track;
    this.onSpliceScript = options.onSpliceScript;
    this.nowMs = options.nowMs ?? (() => performance.now());
  }

  /**
   * Forward one outgoing native/hybrid S2S PCM frame through the breaker.
   *
   * Returns `true` if forwarded, `false` if blocked. Once `trip()` has been
   * called, zero frames are ever forwarded to the underlying track.
   */
  async forwardFrame(frame: AudioFrameLike): Promise<boolean> {
    if (this.tripped) {
      this.framesDroppedAfterTrip += 1;
      return false;
    }
    await this.track.captureFrame(frame);
    this.framesForwarded += 1;
    return true;
  }

  /**
   * Immediately latch closed, flush buffered audio, hard-mute the output track
   * (<100ms SLA), and splice the scripted 988 response if supplied.
   */
  async trip(
    reason: CircuitBreakerTripReason,
    splicedScript: string | null = null
  ): Promise<CircuitBreakerTripReceipt> {
    // Flip latch synchronously BEFORE any await so zero concurrent frames leak.
    if (this.tripped) {
      if (this.tripInFlight) {
        return this.tripInFlight;
      }
      return (
        this.tripReceipt ?? {
          tripped: true,
          reason,
          muteLatencyMs: 0,
          slaBreached: false,
          framesDroppedAfterTrip: this.framesDroppedAfterTrip,
          splicedScript,
        }
      );
    }

    this.tripped = true;
    const startedAt = this.nowMs();

    this.tripInFlight = (async (): Promise<CircuitBreakerTripReceipt> => {
      try {
        if (this.track.clearBuffer) {
          await this.track.clearBuffer();
        }
        await this.track.mute();
      } catch (error) {
        log.error(
          { sessionId: this.sessionId, reason, error: String(error) },
          'AUDIO_CIRCUIT_BREAKER_MUTE_ERROR'
        );
      }

      const muteLatencyMs = Math.max(0, this.nowMs() - startedAt);
      const slaBreached = muteLatencyMs > AUDIO_CIRCUIT_BREAKER_SLA_MS;

      log.warn(
        {
          sessionId: this.sessionId,
          reason,
          muteLatencyMs: Number(muteLatencyMs.toFixed(3)),
          slaMs: AUDIO_CIRCUIT_BREAKER_SLA_MS,
          slaBreached,
          framesForwardedBeforeTrip: this.framesForwarded,
        },
        'AUDIO_CIRCUIT_BREAKER_TRIPPED'
      );

      if (splicedScript !== null && this.onSpliceScript) {
        try {
          await this.onSpliceScript(splicedScript);
        } catch (error) {
          log.error(
            { sessionId: this.sessionId, reason, error: String(error) },
            'AUDIO_CIRCUIT_BREAKER_SPLICE_ERROR'
          );
        }
      }

      const receipt: CircuitBreakerTripReceipt = {
        tripped: true,
        reason,
        muteLatencyMs,
        slaBreached,
        framesDroppedAfterTrip: this.framesDroppedAfterTrip,
        splicedScript,
      };
      this.tripReceipt = receipt;
      return receipt;
    })();

    return this.tripInFlight;
  }

  isTripped(): boolean {
    return this.tripped;
  }

  getMetrics(): {
    readonly state: 'closed' | 'tripped';
    readonly framesForwarded: number;
    readonly framesDroppedAfterTrip: number;
    readonly lastReceipt: CircuitBreakerTripReceipt | null;
  } {
    return {
      state: this.tripped ? 'tripped' : 'closed',
      framesForwarded: this.framesForwarded,
      framesDroppedAfterTrip: this.framesDroppedAfterTrip,
      lastReceipt: this.tripReceipt,
    };
  }
}
