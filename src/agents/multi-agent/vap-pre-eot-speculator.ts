/**
 * 50 Hz VAP Pre-EOT Speculative Trigger & Acoustic Backchannel Valley Shield
 * (`VAP_PRE_EOT_SPECULATION`, off by default).
 *
 * Bridges continuous 50 Hz Voice Activity Projection (`VapProjectionReport`) into:
 * 1. **Pre-EOT Speculation:** When `pShift >= 0.65` on a clear non-setup utterance
 *    (>= 3 words, punctuated or `pShift >= 0.78`), tightens LiveKit's `endpointing.minDelay`
 *    to `100 ms` and pre-releases `PAUSE_HOLD` (`0 ms`) ~200-300 ms ahead of static timers.
 * 2. **Backchannel Valley Shield:** Opens a bounded 320 ms safe-backchannel window only
 *    when `pBackchannel >= 0.62` and `pShift < 0.55`, eliminating stepped-on backchannels.
 *
 * @module agents/multi-agent/vap-pre-eot-speculator
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { updatePauseHoldEotHint } from '../../speech/output-control/index.js';
import type { VapProjectionReport } from '../../speech/turn-taking/index.js';
import { createLogger } from '../../utils/safe-logger.js';
import { isTrailingTagSetupClause } from './human-micro-speech.js';
import type { LiveCallBehaviorsInput } from './live-call-behaviors.js';
import { createReversibleInterimTracker } from './reversible-speculative-audio.js';
import type { VapEndpointingActuator } from './vap-endpointing-actuator.js';

const log = createLogger({ module: 'VapPreEotSpeculator' });

const PRE_EOT_MIN_DELAY_MS = 60;
const PRE_EOT_PSHIFT_PUNCT = 0.65;
const PRE_EOT_PSHIFT_INTERIM_PUNCT = 0.78;
const PRE_EOT_PSHIFT_ACOUSTIC_UNPUNCT = 0.82;
const MIN_WORDS_FOR_PRE_EOT = 3;
const MIN_WORDS_FOR_INTERIM_PRE_EOT = 4;
const BC_VALLEY_MIN_PROB = 0.62;
const BC_VALLEY_MAX_SHIFT = 0.55;
const BC_VALLEY_TTL_MS = 320;
const SHIFT_BLOCK_TTL_MS = 450;
const TERMINAL_PUNCT_RE = /[.!?]\s*$/;
const TRAILING_CONNECTOR_RE =
  /\b(?:and|but|so|or|because|since|while|though|if|when|that|which|who|to|for|with|from|in|on|at|of|the|a|an|like|well|um|uh|just|really|actually)\s*$/i;

export interface VapPreEotSpeculator {
  readonly observeTranscript: (transcript: string, isFinal?: boolean) => void;
  readonly onSpeculativeTurnShift: (proj: VapProjectionReport, nowMs?: number) => boolean;
  readonly onBackchannelWindow: (proj: VapProjectionReport, nowMs?: number) => boolean;
  readonly isSafeBackchannelWindow: (nowMs?: number) => boolean;
  readonly isTurnShiftImminent: (nowMs?: number) => boolean;
  readonly resetTurn: () => void;
}

const activeSpeculatorsBySession = new Map<string, VapPreEotSpeculator>();

/** True when 50 Hz VAP for `sessionId` currently sees an imminent turn-shift (`pShift >= 0.55`). */
export function isBackchannelBlockedByVap(sessionId: string, nowMs = Date.now()): boolean {
  const spec = activeSpeculatorsBySession.get(sessionId);
  return spec ? spec.isTurnShiftImminent(nowMs) : false;
}

function vapPreEotSpeculationOn(env: Env = process.env): boolean {
  return flagOn('VAP_PRE_EOT_SPECULATION', env);
}

function evaluateSpeculativeShift(
  transcript: string,
  isFinal: boolean,
  pShift: number
): { readonly hasPunct: boolean; readonly eligible: boolean } {
  const words = transcript ? transcript.split(/\s+/).filter(Boolean).length : 0;
  const minWords = isFinal ? MIN_WORDS_FOR_PRE_EOT : MIN_WORDS_FOR_INTERIM_PRE_EOT;
  if (words < minWords || isTrailingTagSetupClause(transcript)) {
    return { hasPunct: false, eligible: false };
  }
  const hasPunct = TERMINAL_PUNCT_RE.test(transcript);
  if (hasPunct) {
    const minShift = isFinal ? PRE_EOT_PSHIFT_PUNCT : PRE_EOT_PSHIFT_INTERIM_PUNCT;
    return { hasPunct: true, eligible: pShift >= minShift };
  }
  const acousticComplete =
    isFinal &&
    words >= MIN_WORDS_FOR_INTERIM_PRE_EOT &&
    !TRAILING_CONNECTOR_RE.test(transcript) &&
    pShift >= PRE_EOT_PSHIFT_ACOUSTIC_UNPUNCT;
  return { hasPunct: false, eligible: acousticComplete };
}

/**
 * Create a per-session 50 Hz VAP pre-EOT speculator + backchannel valley shield,
 * or `null` when `VAP_PRE_EOT_SPECULATION` is off.
 */
export function createVapPreEotSpeculator(params: {
  readonly sessionId?: string;
  readonly endpointActuator: VapEndpointingActuator;
  readonly env?: Env;
}): VapPreEotSpeculator | null {
  const env = params.env ?? process.env;
  if (!vapPreEotSpeculationOn(env)) return null;

  const { sessionId, endpointActuator } = params;
  let latestTranscript = '';
  let latestIsFinal = false;
  let speculatedThisTurn = false;
  let valleyExpiresAt = -Infinity;
  let shiftBlockUntil = -Infinity;

  const speculator: VapPreEotSpeculator = {
    observeTranscript(transcript: string, isFinal = true): void {
      latestTranscript = transcript.trim();
      latestIsFinal = isFinal;
    },

    onSpeculativeTurnShift(proj: VapProjectionReport, nowMs = Date.now()): boolean {
      if (proj.pShift >= BC_VALLEY_MAX_SHIFT) {
        shiftBlockUntil = nowMs + SHIFT_BLOCK_TTL_MS;
        valleyExpiresAt = -Infinity;
      }
      if (speculatedThisTurn) return false;
      const { hasPunct, eligible } = evaluateSpeculativeShift(
        latestTranscript,
        latestIsFinal,
        proj.pShift
      );
      if (!eligible) return false;

      speculatedThisTurn = true;
      valleyExpiresAt = -Infinity;
      endpointActuator.onAcousticEot({
        probability: proj.pShift,
        threshold: hasPunct ? PRE_EOT_PSHIFT_PUNCT : PRE_EOT_PSHIFT_ACOUSTIC_UNPUNCT,
        endTurn: true,
        recommendedWaitMs: PRE_EOT_MIN_DELAY_MS,
        source: 'prosodic_acoustic_eot',
        reason: hasPunct ? 'vap_pre_eot_speculation' : 'vap_acoustic_unpunct_speculation',
      });
      if (sessionId) {
        updatePauseHoldEotHint(sessionId, {
          action: 'end_turn',
          recommendedWaitMs: 0,
          probability: proj.pShift,
          recordedAt: nowMs,
        });
      }
      const pShift = Number(proj.pShift.toFixed(3));
      log.info(
        { sessionId, pShift, hasPunct, minDelayMs: PRE_EOT_MIN_DELAY_MS },
        'VAP_PRE_EOT_SPECULATED'
      );
      return true;
    },

    onBackchannelWindow(proj: VapProjectionReport, nowMs = Date.now()): boolean {
      if (proj.pBackchannel < BC_VALLEY_MIN_PROB || proj.pShift >= BC_VALLEY_MAX_SHIFT)
        return false;
      valleyExpiresAt = nowMs + BC_VALLEY_TTL_MS;
      return true;
    },

    isSafeBackchannelWindow(nowMs = Date.now()): boolean {
      return nowMs <= valleyExpiresAt && nowMs > shiftBlockUntil;
    },

    isTurnShiftImminent(nowMs = Date.now()): boolean {
      return nowMs <= shiftBlockUntil;
    },

    resetTurn(): void {
      latestTranscript = '';
      latestIsFinal = false;
      speculatedThisTurn = false;
      valleyExpiresAt = -Infinity;
      shiftBlockUntil = -Infinity;
    },
  };
  if (sessionId) activeSpeculatorsBySession.set(sessionId, speculator);
  return speculator;
}

/** Attach session transcript & speaking-reset listeners for a live `VapPreEotSpeculator`. */
export function attachVapPreEotListeners(
  input: LiveCallBehaviorsInput,
  speculator: VapPreEotSpeculator | null
): void {
  if (!speculator) return;
  const evs = input.sessionWithEvents as {
    on?: (event: string, h: (ev: unknown) => void) => void;
  };
  if (!evs.on) return;
  const reversible = createReversibleInterimTracker(input.sessionId);
  const onTr = (ev: unknown): void => {
    const rec = ev as { transcript?: string; isFinal?: boolean } | undefined;
    if (!rec?.transcript) return;
    const isFinal = rec.isFinal !== false;
    speculator.observeTranscript(rec.transcript, isFinal);
    if (isFinal) reversible.onFinalTranscript(rec.transcript);
    else reversible.observeInterim(rec.transcript);
  };
  const onSp = (ev: unknown): void => {
    if ((ev as { newState?: string } | undefined)?.newState === 'speaking') {
      speculator.resetTurn();
      reversible.abort();
    }
  };
  evs.on('user_input_transcribed', onTr);
  evs.on('agent_state_changed', onSp);
  input.sessionEventHandlers.push(
    { event: 'user_input_transcribed', handler: onTr },
    { event: 'agent_state_changed', handler: onSp }
  );
  input.cleanupFunctions.push(() => {
    speculator.resetTurn();
    reversible.abort(true);
    if (input.sessionId) activeSpeculatorsBySession.delete(input.sessionId);
  });
}
