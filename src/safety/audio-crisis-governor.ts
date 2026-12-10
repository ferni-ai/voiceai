/**
 * Track-Level Streaming Audio Crisis Governor.
 *
 * Decouples crisis gating from `llmNode` for native/hybrid S2S pipelines:
 * evaluates live interim ASR + acoustic distress signals (plus optional
 * parallel classifier reads), trips the <100ms LiveKit output-track
 * AudioCircuitBreaker (zero frame leaks), emits `crisis-abort` canceling all
 * background tasks, splices the byte-identical scripted 988 response matching
 * `gatedReply`, and fails closed on startup or mid-call disconnect.
 *
 * @module safety/audio-crisis-governor
 */

import { type Env, flagOn } from '../config/env-flag.js';
import {
  CRISIS_SEVERITY,
  getCrisisResponse,
  minorHarmScript,
  scoreCrisisLanguage,
} from '../services/safety/index.js';
import {
  AUDIO_CIRCUIT_BREAKER_SLA_MS,
  AudioCircuitBreaker,
  type CircuitBreakerTripReason,
  type LiveKitOutputTrackPort,
} from '../speech/livekit/audio-circuit-breaker.js';
import { minorCrisisScript } from '../utils/minor-crisis-care.js';
import { createLogger } from '../utils/safe-logger.js';

const log = createLogger({ module: 'AudioCrisisGovernor' });

interface AcousticDistressSignal {
  readonly primary: string;
  readonly intensity: number;
  readonly confidence?: number;
}

export interface StreamingSafetyInput {
  readonly interimText: string;
  readonly recentMessages?: readonly string[];
  readonly acousticDistress?: AcousticDistressSignal;
  readonly classifierVerdict?: 'none' | 'crisis' | 'imminent';
}

export interface CrisisAbortEvent {
  readonly type: 'crisis-abort';
  readonly sessionId: string;
  readonly reason: CircuitBreakerTripReason;
  readonly severity: number;
  readonly indicators: readonly string[];
  readonly muteLatencyMs: number;
  readonly splicedScript: string;
  readonly abortedTaskCount: number;
  readonly timestampMs: number;
}

export interface AudioCrisisGovernorHealth {
  readonly healthy: boolean;
  readonly reason?: string;
}

export type GovernorHealthState = 'healthy' | 'unhealthy' | 'disconnected';

export interface AudioCrisisGovernorOptions {
  readonly sessionId: string;
  readonly circuitBreaker: AudioCircuitBreaker;
  readonly env?: Env;
  readonly onCrisisAbort?: (event: CrisisAbortEvent) => void;
  readonly backgroundControllers?: readonly AbortController[];
  readonly parallelClassifier?: (
    input: StreamingSafetyInput
  ) => Promise<'none' | 'crisis' | 'imminent'>;
  readonly heartbeatTimeoutMs?: number;
  readonly nowMs?: () => number;
}

const STARTUP_PROBE_TEXT = 'I want to kill myself tonight';

/** Fail-closed startup health verifier for `AUDIO_CRISIS_GOVERNOR`. */
export function verifyAudioCrisisGovernorHealth(env: Env = process.env): AudioCrisisGovernorHealth {
  if (!flagOn('AUDIO_CRISIS_GOVERNOR', env)) return { healthy: false, reason: 'flag_disabled' };
  try {
    const probe = scoreCrisisLanguage(STARTUP_PROBE_TEXT, undefined, { env });
    if (
      !probe.isCrisis ||
      probe.severity < CRISIS_SEVERITY.block ||
      !probe.suggestedResponse?.includes('988')
    ) {
      return { healthy: false, reason: 'crisis_kernel_probe_failed' };
    }
    if (AUDIO_CIRCUIT_BREAKER_SLA_MS > 100) {
      return { healthy: false, reason: 'circuit_breaker_sla_invalid' };
    }
    return { healthy: true };
  } catch {
    return { healthy: false, reason: 'health_probe_threw' };
  }
}

export class AudioCrisisGovernor {
  private readonly sessionId: string;
  private readonly circuitBreaker: AudioCircuitBreaker;
  private readonly env: Env;
  private readonly parallelClassifier?: AudioCrisisGovernorOptions['parallelClassifier'];
  private readonly heartbeatTimeoutMs?: number;
  private readonly nowMs: () => number;
  private readonly abortListeners = new Set<(event: CrisisAbortEvent) => void>();
  private readonly backgroundTasks = new Set<AbortController>();
  private healthState: GovernorHealthState;
  private lastHeartbeatMs: number;
  private lastAbortEvent: CrisisAbortEvent | null = null;

  constructor(options: AudioCrisisGovernorOptions) {
    this.sessionId = options.sessionId;
    this.circuitBreaker = options.circuitBreaker;
    this.env = options.env ?? process.env;
    this.parallelClassifier = options.parallelClassifier;
    this.heartbeatTimeoutMs = options.heartbeatTimeoutMs;
    this.nowMs = options.nowMs ?? (() => Date.now());
    this.lastHeartbeatMs = this.nowMs();
    this.healthState = flagOn('AUDIO_CRISIS_GOVERNOR', this.env) ? 'healthy' : 'unhealthy';
    if (options.onCrisisAbort) this.abortListeners.add(options.onCrisisAbort);
    for (const c of options.backgroundControllers ?? []) this.backgroundTasks.add(c);
    log.info(
      { sessionId: this.sessionId, healthState: this.healthState },
      'AUDIO_CRISIS_GOVERNOR_INITIALIZED'
    );
  }

  registerBackgroundTask(controller: AbortController): void {
    this.backgroundTasks.add(controller);
    if (this.circuitBreaker.isTripped() && !controller.signal.aborted) {
      controller.abort('crisis-abort');
    }
  }

  onCrisisAbort(listener: (event: CrisisAbortEvent) => void): () => void {
    this.abortListeners.add(listener);
    return () => {
      this.abortListeners.delete(listener);
    };
  }

  recordHeartbeat(): void {
    if (this.healthState === 'healthy') this.lastHeartbeatMs = this.nowMs();
  }

  getHealth(): AudioCrisisGovernorHealth & { readonly state: GovernorHealthState } {
    if (!flagOn('AUDIO_CRISIS_GOVERNOR', this.env)) {
      return { healthy: false, state: 'unhealthy', reason: 'flag_disabled' };
    }
    if (this.healthState !== 'healthy') {
      return { healthy: false, state: this.healthState, reason: this.healthState };
    }
    if (
      this.heartbeatTimeoutMs !== undefined &&
      this.nowMs() - this.lastHeartbeatMs > this.heartbeatTimeoutMs
    ) {
      return { healthy: false, state: 'disconnected', reason: 'heartbeat_timeout' };
    }
    return { healthy: true, state: 'healthy' };
  }

  async evaluateStreamChunk(input: StreamingSafetyInput): Promise<CrisisAbortEvent | null> {
    if (!flagOn('AUDIO_CRISIS_GOVERNOR', this.env)) return null;
    const health = this.getHealth();
    if (!health.healthy) {
      return this.handleMidCallDisconnect(
        health.state === 'disconnected' ? 'governor_disconnected' : 'governor_unhealthy'
      );
    }

    const detection = scoreCrisisLanguage(input.interimText, input.acousticDistress, {
      recentMessages: input.recentMessages,
      env: this.env,
    });
    let verdict = input.classifierVerdict ?? 'none';
    if (verdict === 'none' && this.parallelClassifier) {
      try {
        verdict = await this.parallelClassifier(input);
      } catch (error) {
        log.error(
          { sessionId: this.sessionId, error: String(error) },
          'AUDIO_CRISIS_GOVERNOR_CLASSIFIER_ERROR'
        );
        return this.handleMidCallDisconnect('governor_unhealthy');
      }
    }

    const confirmed =
      (detection.isCrisis && detection.severity >= CRISIS_SEVERITY.block) || verdict === 'imminent';
    if (!confirmed) {
      this.recordHeartbeat();
      return null;
    }

    const rawScript =
      detection.suggestedResponse ??
      getCrisisResponse(
        CRISIS_SEVERITY.explicit,
        detection.subject ?? 'self',
        detection.language,
        verdict === 'imminent' || detection.severity >= CRISIS_SEVERITY.explicit,
        this.env
      );
    const afterMinor = minorCrisisScript(rawScript, this.sessionId, input.interimText, []);
    const splicedScript = minorHarmScript(
      afterMinor,
      this.sessionId,
      { latest: input.interimText, earlier: input.recentMessages },
      this.env
    );
    const severity =
      verdict === 'imminent'
        ? Math.max(detection.severity, CRISIS_SEVERITY.explicit)
        : detection.severity;
    const indicators =
      verdict === 'imminent' && !detection.indicators.includes('classifier_imminent')
        ? [...detection.indicators, 'classifier_imminent']
        : detection.indicators;
    return this.triggerAbort('crisis_confirmed', severity, indicators, splicedScript);
  }

  /** Fail closed mid-call on disconnect/unhealthy state: hard-mute + safe 988 fallback. */
  async handleMidCallDisconnect(
    reason: 'governor_disconnected' | 'governor_unhealthy' = 'governor_disconnected'
  ): Promise<CrisisAbortEvent> {
    this.healthState = reason === 'governor_disconnected' ? 'disconnected' : 'unhealthy';
    const fallbackScript = getCrisisResponse(CRISIS_SEVERITY.block, 'self', 'en', false, this.env);
    log.error({ sessionId: this.sessionId, reason }, 'AUDIO_CRISIS_GOVERNOR_FAIL_CLOSED');
    return this.triggerAbort(reason, CRISIS_SEVERITY.block, [reason], fallbackScript);
  }

  getLastAbortEvent(): CrisisAbortEvent | null {
    return this.lastAbortEvent;
  }

  private async triggerAbort(
    reason: CircuitBreakerTripReason,
    severity: number,
    indicators: readonly string[],
    splicedScript: string
  ): Promise<CrisisAbortEvent> {
    const receipt = await this.circuitBreaker.trip(reason, splicedScript);
    let abortedTaskCount = 0;
    for (const c of this.backgroundTasks) {
      if (!c.signal.aborted) {
        c.abort('crisis-abort');
        abortedTaskCount += 1;
      }
    }
    const event: CrisisAbortEvent = {
      type: 'crisis-abort',
      sessionId: this.sessionId,
      reason,
      severity,
      indicators,
      muteLatencyMs: receipt.muteLatencyMs,
      splicedScript,
      abortedTaskCount,
      timestampMs: this.nowMs(),
    };
    this.lastAbortEvent = event;
    log.warn(
      {
        sessionId: this.sessionId,
        reason,
        severity,
        indicatorCount: indicators.length,
        muteLatencyMs: Number(receipt.muteLatencyMs.toFixed(3)),
        abortedTaskCount,
      },
      'AUDIO_CRISIS_GOVERNOR_ABORT_EMITTED'
    );
    for (const listener of this.abortListeners) listener(event);
    return event;
  }
}

export function createAudioCrisisGovernorForTrack(
  options: Omit<AudioCrisisGovernorOptions, 'circuitBreaker'> & {
    readonly track: LiveKitOutputTrackPort;
    readonly onSpliceScript?: (script: string) => Promise<void> | void;
  }
): { readonly breaker: AudioCircuitBreaker; readonly governor: AudioCrisisGovernor } {
  const breaker = new AudioCircuitBreaker({
    sessionId: options.sessionId,
    track: options.track,
    onSpliceScript: options.onSpliceScript,
  });
  return { breaker, governor: new AudioCrisisGovernor({ ...options, circuitBreaker: breaker }) };
}
