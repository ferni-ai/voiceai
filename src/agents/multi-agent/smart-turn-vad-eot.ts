/**
 * Smart-Turn v3.2 Neural ONNX + LiveKit VAD Endpointing Bridge (`SMART_TURN_VAD_EOT`, off by default).
 *
 * Pairs Cartesia Ink-2 streaming transcription with LiveKit Silero VAD + async Rust Smart-Turn v3.2
 * CPU ONNX (`[1, 80, 800]` FFT Whisper log-Mel on libuv's worker thread pool -> 0 ms event-loop stall):
 * - Complete punctuated turns commit at 140 ms (`PAUSE_HOLD` 0 ms release)
 * - Unpunctuated `vad_end` partials hold briefly (360 ms) until Ink-2 delivers punctuation (zero false starts)
 * - Trailing setup clauses (`"...onto my keyboard."`) hold at 580 ms; incomplete ONNX pauses hold >= 650 ms
 *
 * @module agents/multi-agent/smart-turn-vad-eot
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { updatePauseHoldEotHint } from '../../speech/output-control/index.js';
import {
  isIncompleteMidThoughtClause,
  MID_THOUGHT_HOLD_MS,
  type AcousticEotEvaluation,
} from '../../speech/turn-taking/index.js';
import { createLogger } from '../../utils/safe-logger.js';
import { isStoryOpenerClause, isTrailingTagSetupClause } from './human-micro-speech.js';
import type { LiveCallBehaviorsInput } from './live-call-behaviors.js';
import type { VapEndpointingActuator } from './vap-endpointing-actuator.js';

const log = createLogger({ module: 'SmartTurnVadEot' });

const COMPLETE_TURN_MIN_DELAY_MS = 120;
const CONFIDENT_DELIGHT_MIN_DELAY_MS = 60;
const HIGH_CONF_UNPUNCT_VAD_DELAY_MS = 100;
const HIGH_CONF_UNPUNCT_HOLD_MS = 200;
const HIGH_CONF_UNPUNCT_PROB = 0.86;
const FAST_UNPUNCT_PROB = 0.78;
const FINAL_PUNCT_MIN_ACOUSTIC_PROB = 0.35;
const UNPUNCTUATED_VAD_HOLD_MS = 260;
const TRAILING_SETUP_HOLD_MS = 580;
const TRAILING_TAG_DELIGHT_HOLD_MS = 1450;
const STORY_OPENER_DELIGHT_HOLD_MS = 2100;
const INCOMPLETE_HOLD_MIN_MS = 650;
const TERMINAL_PUNCT_RE = /[.!?]\s*$/;
const INCOMPLETE_CONNECTOR_RE =
  /\b(?:and|but|so|or|because|since|while|though|if|when|that|which|who|to|for|with|from|in|on|at|of|the|a|an|like|well|um|uh|just)\s*$/i;

interface SmartTurnPlaneLike {
  readonly flags: { readonly rustAcousticEot: boolean };
  readonly perception: {
    readonly isAcousticEotActive: boolean;
    readonly isUsingOnnxEot: boolean;
    readonly resetTurn: () => void;
  } | null;
  readonly evaluateEndOfTurn: (opts?: { readonly textEotProb?: number }) => AcousticEotEvaluation;
  readonly evaluateEndOfTurnAsync?: (opts?: {
    readonly textEotProb?: number;
  }) => Promise<AcousticEotEvaluation>;
}

interface HoldParams {
  readonly sessionId?: string;
  readonly endpointActuator: VapEndpointingActuator;
  readonly waitMs: number;
  readonly reason: string;
  readonly trigger: 'vad_end' | 'transcript';
  readonly nowMs: number;
}

function smartTurnVadEotOn(env: Env = process.env): boolean {
  return flagOn('SMART_TURN_VAD_EOT', env);
}

function applyHold(p: HoldParams): void {
  const minDelayMs = p.endpointActuator.onAcousticEot({
    probability: 0.32,
    threshold: 0.58,
    endTurn: false,
    recommendedWaitMs: p.waitMs,
    source: 'prosodic_acoustic_eot',
    reason: p.reason,
  });
  if (p.sessionId) {
    updatePauseHoldEotHint(p.sessionId, {
      action: 'hold_turn',
      recommendedWaitMs: p.waitMs,
      probability: 0.32,
      recordedAt: p.nowMs,
    });
  }
  log.info(
    { sessionId: p.sessionId, trigger: p.trigger, minDelayMs, reason: p.reason },
    'SMART_TURN_EOT_DECISION'
  );
}

function resolveUnpunctHoldMs(evaluation: AcousticEotEvaluation, fastCommit: boolean): number {
  return fastCommit && evaluation.endTurn && evaluation.probability >= 0.72
    ? HIGH_CONF_UNPUNCT_HOLD_MS
    : UNPUNCTUATED_VAD_HOLD_MS;
}

function resolveSmartTurnTiming(params: {
  readonly evaluation: AcousticEotEvaluation;
  readonly trigger: 'vad_end' | 'transcript';
  readonly unpunctuated: boolean;
  readonly acousticUnpunctEligible: boolean;
  readonly finalPunctuatedComplete?: boolean;
  readonly delightOn: boolean;
  readonly speculativeOn?: boolean;
}): { readonly tunedWaitMs: number; readonly effectiveEnd: boolean } {
  const { evaluation, trigger, unpunctuated, acousticUnpunctEligible, delightOn } = params;
  const fastCommit = delightOn || Boolean(params.speculativeOn);
  const completeFloor =
    fastCommit && evaluation.probability >= 0.72
      ? CONFIDENT_DELIGHT_MIN_DELAY_MS
      : COMPLETE_TURN_MIN_DELAY_MS;
  const isUnpunctVad = trigger === 'vad_end' && unpunctuated;
  const unpunctProbThreshold = fastCommit ? FAST_UNPUNCT_PROB : HIGH_CONF_UNPUNCT_PROB;
  const fastUnpunctCommit =
    isUnpunctVad &&
    acousticUnpunctEligible &&
    evaluation.endTurn &&
    evaluation.probability >= unpunctProbThreshold;
  const holdUnpunct = isUnpunctVad && !fastUnpunctCommit;
  const finalPunctOverride =
    Boolean(params.finalPunctuatedComplete) &&
    evaluation.probability >= FINAL_PUNCT_MIN_ACOUSTIC_PROB;
  const effectiveEnd = (evaluation.endTurn || finalPunctOverride) && !holdUnpunct;
  const endFloor = fastUnpunctCommit
    ? HIGH_CONF_UNPUNCT_VAD_DELAY_MS
    : holdUnpunct
      ? resolveUnpunctHoldMs(evaluation, fastCommit)
      : completeFloor;
  const tunedWaitMs =
    evaluation.endTurn || finalPunctOverride
      ? endFloor
      : Math.max(evaluation.recommendedWaitMs, INCOMPLETE_HOLD_MIN_MS);
  return { tunedWaitMs, effectiveEnd };
}

const activeHoldUntilBySession = new Map<string, number>();

/** True while Smart-Turn has an active incomplete/setup hold that other actuators must not clobber. */
export function isSmartTurnHoldActive(sessionId: string | undefined, nowMs = Date.now()): boolean {
  if (!sessionId) return false;
  const until = activeHoldUntilBySession.get(sessionId);
  if (until === undefined) return false;
  if (nowMs >= until) {
    activeHoldUntilBySession.delete(sessionId);
    return false;
  }
  return true;
}

function recordSmartTurnHoldState(
  sessionId: string | undefined,
  effectiveEnd: boolean,
  tunedWaitMs: number,
  nowMs: number
): void {
  if (!sessionId) return;
  if (effectiveEnd) {
    activeHoldUntilBySession.delete(sessionId);
  } else {
    activeHoldUntilBySession.set(sessionId, nowMs + Math.max(400, tunedWaitMs));
  }
}

function applyEvaluationResult(params: {
  readonly sessionId?: string;
  readonly endpointActuator: VapEndpointingActuator;
  readonly evaluation: AcousticEotEvaluation;
  readonly trigger: 'vad_end' | 'transcript';
  readonly unpunctuated: boolean;
  readonly acousticUnpunctEligible: boolean;
  readonly finalPunctuatedComplete?: boolean;
  readonly delightOn: boolean;
  readonly speculativeOn?: boolean;
  readonly nowMs: number;
}): void {
  const { sessionId, endpointActuator, evaluation, trigger, nowMs } = params;
  const { tunedWaitMs, effectiveEnd } = resolveSmartTurnTiming(params);
  // Only clear explicit setup-clause holds on confirmed turn end; never let transient mid-sentence
  // `vad_end` ONNX dips lock out speculative pre-tightening for 1,000+ ms.
  if (effectiveEnd) recordSmartTurnHoldState(sessionId, true, 0, nowMs);
  const minDelayMs = endpointActuator.onAcousticEot({
    ...evaluation,
    endTurn: effectiveEnd,
    recommendedWaitMs: tunedWaitMs,
  });
  if (sessionId) {
    updatePauseHoldEotHint(sessionId, {
      action: effectiveEnd ? 'end_turn' : 'hold_turn',
      recommendedWaitMs: effectiveEnd ? 0 : tunedWaitMs,
      probability: evaluation.probability,
      recordedAt: nowMs,
    });
  }
  log.info(
    {
      sessionId,
      trigger,
      source: evaluation.source,
      probability: Number(evaluation.probability.toFixed(3)),
      endTurn: effectiveEnd,
      tunedWaitMs,
      minDelayMs,
      reason: evaluation.reason,
    },
    'SMART_TURN_EOT_DECISION'
  );
}

interface EotDispatchFlightState {
  inFlight: boolean;
  pendingRun: (() => void) | null;
}

function scheduleAsyncEotEval(
  flight: EotDispatchFlightState,
  isCurrent: () => boolean,
  plane: SmartTurnPlaneLike,
  textEotProb: number | undefined,
  finish: (evaluation: AcousticEotEvaluation) => void
): void {
  const startRun = (): void => {
    if (!isCurrent()) return;
    const evalAsync = plane.evaluateEndOfTurnAsync;
    if (typeof evalAsync !== 'function') return;
    flight.inFlight = true;
    const onSettled = (): void => {
      flight.inFlight = false;
      const next = flight.pendingRun;
      flight.pendingRun = null;
      next?.();
    };
    void evalAsync.call(plane, { textEotProb }).then(
      (evaluation) => {
        finish(evaluation);
        onSettled();
      },
      () => {
        onSettled();
      }
    );
  };
  if (flight.inFlight) flight.pendingRun = startRun;
  else startRun();
}

function dispatchSmartTurnEval(params: {
  readonly sessionId?: string;
  readonly plane: SmartTurnPlaneLike;
  readonly endpointActuator: VapEndpointingActuator;
  readonly latestTranscript: string;
  readonly latestIsFinal: boolean;
  readonly vadEnded?: boolean;
  readonly trigger: 'vad_end' | 'transcript';
  readonly textEotProb?: number;
  readonly delightOn: boolean;
  readonly speculativeOn?: boolean;
  readonly getSeq: () => number;
  readonly nextSeq: () => number;
  readonly flight: EotDispatchFlightState;
}): void {
  const {
    sessionId,
    plane,
    endpointActuator,
    latestTranscript,
    latestIsFinal,
    trigger,
    textEotProb,
    delightOn,
    flight,
  } = params;
  if (latestTranscript.length > 0 && isIncompleteMidThoughtClause(latestTranscript)) {
    params.nextSeq();
    flight.pendingRun = null;
    const nowMs = Date.now();
    recordSmartTurnHoldState(sessionId, false, MID_THOUGHT_HOLD_MS, nowMs);
    applyHold({
      sessionId,
      endpointActuator,
      waitMs: MID_THOUGHT_HOLD_MS,
      reason: 'mid_thought_clause_hold',
      trigger,
      nowMs,
    });
    return;
  }
  if (latestTranscript.length > 0 && isTrailingTagSetupClause(latestTranscript)) {
    params.nextSeq();
    flight.pendingRun = null;
    const holdExtended = delightOn || Boolean(params.speculativeOn);
    const isStoryOpener = holdExtended && isStoryOpenerClause(latestTranscript);
    const waitMs = isStoryOpener
      ? STORY_OPENER_DELIGHT_HOLD_MS
      : holdExtended
        ? TRAILING_TAG_DELIGHT_HOLD_MS
        : TRAILING_SETUP_HOLD_MS;
    recordSmartTurnHoldState(sessionId, false, waitMs, Date.now());
    applyHold({
      sessionId,
      endpointActuator,
      waitMs,
      reason: isStoryOpener ? 'story_opener_hold' : 'trailing_setup_clause',
      trigger,
      nowMs: Date.now(),
    });
    return;
  }
  const seq = params.nextSeq();
  const unpunctuated = !TERMINAL_PUNCT_RE.test(latestTranscript);
  const wordCount = latestTranscript ? latestTranscript.split(/\s+/).filter(Boolean).length : 0;
  const acousticUnpunctEligible =
    latestIsFinal &&
    unpunctuated &&
    wordCount >= 4 &&
    !INCOMPLETE_CONNECTOR_RE.test(latestTranscript) &&
    !isIncompleteMidThoughtClause(latestTranscript);
  const finalPunctuatedComplete =
    trigger === 'transcript' &&
    (latestIsFinal || Boolean(params.vadEnded)) &&
    !unpunctuated &&
    wordCount >= 4 &&
    !INCOMPLETE_CONNECTOR_RE.test(latestTranscript);
  const finish = (evaluation: AcousticEotEvaluation): void => {
    if (seq !== params.getSeq()) return;
    applyEvaluationResult({
      sessionId,
      endpointActuator,
      evaluation,
      trigger,
      unpunctuated,
      acousticUnpunctEligible,
      finalPunctuatedComplete,
      delightOn,
      speculativeOn: params.speculativeOn,
      nowMs: Date.now(),
    });
  };
  if (typeof plane.evaluateEndOfTurnAsync === 'function') {
    scheduleAsyncEotEval(flight, () => seq === params.getSeq(), plane, textEotProb, finish);
  } else {
    finish(plane.evaluateEndOfTurn({ textEotProb }));
  }
}

/**
 * Attach live async Rust Smart-Turn v3.2 ONNX endpointing control to a session's VAD turn loop.
 * Zero-cost no-op when `SMART_TURN_VAD_EOT` is off.
 */
export function attachSmartTurnVadEot(
  input: LiveCallBehaviorsInput,
  plane: SmartTurnPlaneLike,
  endpointActuator: VapEndpointingActuator,
  env: Env = process.env
): boolean {
  if (!smartTurnVadEotOn(env) || !plane.flags.rustAcousticEot) return false;
  const events = input.sessionWithEvents as {
    on?: (event: string, h: (ev: unknown) => void) => void;
  };
  if (!events.on) return false;

  const { sessionId } = input;
  const baseEval = {
    sessionId,
    plane,
    endpointActuator,
    delightOn: flagOn('HUMAN_DELIGHT_PRESENCE', env),
    speculativeOn: flagOn('SPECULATIVE_PREWARM_ACTUATOR', env),
  };
  log.info(
    {
      sessionId,
      usingOnnx: plane.perception?.isUsingOnnxEot ?? false,
      isAcousticEotActive: plane.perception?.isAcousticEotActive ?? false,
    },
    'SMART_TURN_VAD_EOT_ACTIVE'
  );

  let latestTranscript = '';
  let latestIsFinal = false;
  let userListening = false;
  let evalSeq = 0;
  const flight: EotDispatchFlightState = { inFlight: false, pendingRun: null };
  const getSeq = (): number => evalSeq;
  const nextSeq = (): number => ++evalSeq;

  const onUserState = (ev: unknown): void => {
    const st = (ev as { newState?: string } | undefined)?.newState;
    if (st === 'speaking') {
      userListening = false;
      return;
    }
    if (st !== 'listening') return;
    userListening = true;
    dispatchSmartTurnEval({ ...baseEval, latestTranscript, latestIsFinal, vadEnded: true, trigger: 'vad_end', getSeq, nextSeq, flight }); // prettier-ignore
  };
  const onTranscript = (ev: unknown): void => {
    const t = (ev as { transcript?: string; isFinal?: boolean } | undefined) ?? {};
    if (t.transcript) {
      latestTranscript = t.transcript.trim();
      latestIsFinal = Boolean(t.isFinal);
    }
    const postVadPunct = userListening && TERMINAL_PUNCT_RE.test(latestTranscript);
    if (
      !latestTranscript ||
      (!isTrailingTagSetupClause(latestTranscript) &&
        !isIncompleteMidThoughtClause(latestTranscript) &&
        !t.isFinal &&
        !postVadPunct)
    )
      return;
    dispatchSmartTurnEval({ ...baseEval, latestTranscript, latestIsFinal, vadEnded: userListening, trigger: 'transcript', textEotProb: t.isFinal || postVadPunct ? 0.82 : undefined, getSeq, nextSeq, flight }); // prettier-ignore
  };
  const onAgentState = (ev: unknown): void => {
    if ((ev as { newState?: string } | undefined)?.newState !== 'speaking') return;
    evalSeq += 1;
    flight.pendingRun = null;
    latestTranscript = '';
    latestIsFinal = false;
    userListening = false;
    plane.perception?.resetTurn();
    endpointActuator.restoreBaseDelay();
  };

  events.on('user_state_changed', onUserState);
  events.on('user_input_transcribed', onTranscript);
  events.on('agent_state_changed', onAgentState);
  input.sessionEventHandlers.push(
    { event: 'user_state_changed', handler: onUserState },
    { event: 'user_input_transcribed', handler: onTranscript },
    { event: 'agent_state_changed', handler: onAgentState }
  );
  return true;
}
