/**
 * Sub-Second Speculative Turn Actuator & Human Volley Brevity (`SPECULATIVE_PREWARM_ACTUATOR`).
 *
 * Drives TurnBench `medianGapMs` and `wordsPerTurn.p50` toward natural human ranges:
 * 1. Tightens LiveKit's live `endpointing.minDelay` down to `100 ms` the moment Rust VAP
 *    or stable final-clause punctuation predicts turn completion (`armSpeculativeEndpoint`),
 *    and restores base delay cleanly on continuation.
 * 2. Classifies whether the caller asked for an explicit multi-item list/explanation vs.
 *    casual banter; on casual non-list turns, injects a concise human-volley directive
 *    (1-2 natural sentences, ~10-22 words) so Ferni stops monologuing and TTS starts faster.
 * 3. Queues a soft pre-speech micro-inhale cue via `queueSessionPreSpeechBreath` on commit.
 *
 * @module agents/multi-agent/speculative-turn-actuator
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { isIncompleteMidThoughtClause } from '../../speech/turn-taking/index.js';
import { agentAudible } from '../../utils/playing-through.js';
import { createLogger } from '../../utils/safe-logger.js';
import { turnLengthOwnsReply } from '../personas/turn-length.js';
import { endpointingDelays } from '../shared/turn-patience.js';
import { queueSessionPreSpeechBreath } from './duplex-living-dsp.js';
import { setSessionRhythmCue } from './frontier-voice-runtime.js';
import {
  buildHumanMicroSpeechDirective,
  callerRequestedDetail,
  isTrailingTagSetupClause,
} from './human-micro-speech.js';
import type { LiveCallBehaviorsInput } from './live-call-behaviors.js';
import { isSmartTurnHoldActive } from './smart-turn-vad-eot.js';

const log = createLogger({ module: 'SpeculativeTurnActuator' });

function speculativePrewarmActuatorOn(env: Env = process.env): boolean {
  return flagOn('SPECULATIVE_PREWARM_ACTUATOR', env);
}

const FAST_COMMIT_DELAY_MS = 60;
const BASE_COMMIT_DELAY_MS = 420;

export interface EndpointingSessionLike {
  agentState?: string;
  userData?: { personaId?: string };
  updateOptions?: (options: { turnHandling: { endpointing: { minDelay: number } } }) => void;
}

function syncSessionRhythmCue(params: {
  readonly sessionId: string;
  readonly clean: string;
  readonly wantsDetail: boolean;
  readonly personaId?: string;
  readonly turnIndex?: number;
  readonly callerLaughterDetected?: boolean;
  readonly preserveRhythmCue?: boolean;
  readonly env: Env;
}): boolean {
  if (params.preserveRhythmCue) return !params.wantsDetail;
  if (params.wantsDetail) {
    setSessionRhythmCue(params.sessionId, null);
    return false;
  }
  const micro = buildHumanMicroSpeechDirective({
    sessionId: params.sessionId,
    personaId: params.personaId,
    transcript: params.clean,
    turnIndex: params.turnIndex ?? 1,
    callerLaughterDetected: params.callerLaughterDetected,
    env: params.env,
  });
  setSessionRhythmCue(
    params.sessionId,
    micro?.cue ??
      (turnLengthOwnsReply(params.env)
        ? 'Casual back-and-forth turn: reply like a real friend. No lectures or bullet lists.'
        : 'Casual back-and-forth turn: reply like a real friend in 1-2 short, natural sentences (12-22 words) — no lectures or bullet lists.')
  );
  return true;
}

function canPreShapeInterim(
  trimmed: string,
  preTightenedInterim: boolean,
  session: EndpointingSessionLike,
  sessionId: string
): boolean {
  return (
    !preTightenedInterim &&
    /[.?!]$/.test(trimmed) &&
    trimmed.split(/\s+/).filter(Boolean).length >= 4 &&
    !isTrailingTagSetupClause(trimmed) &&
    !isIncompleteMidThoughtClause(trimmed) &&
    !isSmartTurnHoldActive(sessionId) &&
    !agentAudible(session)
  );
}

/**
 * Shape the outgoing turn's brevity cue and optionally tighten `minDelay` to 60 ms
 * on crisp finished casual turns. Returns the applied `minDelay` or null.
 */
function applySpeculativeTurnShape(params: {
  readonly session: EndpointingSessionLike;
  readonly sessionId: string;
  readonly transcript: string;
  readonly personaId?: string;
  readonly turnIndex?: number;
  readonly callerLaughterDetected?: boolean;
  readonly vapEndProb?: number;
  readonly preserveRhythmCue?: boolean;
  readonly env?: Env;
}): { readonly minDelayMs: number | null; readonly brevityApplied: boolean } {
  const env = params.env ?? process.env;
  if (!speculativePrewarmActuatorOn(env)) {
    return { minDelayMs: null, brevityApplied: false };
  }
  const clean = params.transcript.trim();
  if (!clean) return { minDelayMs: null, brevityApplied: false };

  const wantsDetail = callerRequestedDetail(clean);
  const brevityApplied = syncSessionRhythmCue({
    sessionId: params.sessionId,
    clean,
    wantsDetail,
    personaId: params.personaId,
    turnIndex: params.turnIndex,
    callerLaughterDetected: params.callerLaughterDetected,
    preserveRhythmCue: params.preserveRhythmCue,
    env,
  });

  let minDelayMs: number | null = null;
  const endsCleanly = /[.?!]$/.test(clean) || (params.vapEndProb ?? 0) >= 0.72;
  if (
    endsCleanly &&
    !isTrailingTagSetupClause(clean) &&
    !isIncompleteMidThoughtClause(clean) &&
    !isSmartTurnHoldActive(params.sessionId) &&
    !agentAudible(params.session)
  ) {
    minDelayMs = FAST_COMMIT_DELAY_MS;
    try {
      params.session.updateOptions?.({
        turnHandling: { endpointing: { minDelay: FAST_COMMIT_DELAY_MS } },
      });
    } catch {
      minDelayMs = null;
    }
    queueSessionPreSpeechBreath(params.sessionId);
    log.debug(
      { sessionId: params.sessionId, minDelayMs, brevityApplied },
      'SPECULATIVE_TURN_SHAPED'
    );
  }
  return { minDelayMs, brevityApplied };
}

/** Install the speculative turn actuator on a live call session. */
export function installSpeculativeTurnActuator(
  input: LiveCallBehaviorsInput,
  env: Env = process.env,
  onShape?: (res: { minDelayMs: number | null; brevityApplied: boolean }) => void
): (() => void) | null {
  if (!speculativePrewarmActuatorOn(env)) return null;
  const { session, sessionId, sessionWithEvents, sessionEventHandlers } = input;
  const epSession: EndpointingSessionLike = session;

  let turnIndex = 0;
  let preTightenedInterim = false;
  let preShapedTurn: { turnIndex: number; wantsDetail: boolean } | null = null;
  let callerSpeaking = false;
  const restoreDelayMs = endpointingDelays(env).minEndpointingDelay || BASE_COMMIT_DELAY_MS;
  const restoreEndpointDelay = (): void => {
    try {
      epSession.updateOptions?.({ turnHandling: { endpointing: { minDelay: restoreDelayMs } } });
    } catch {
      // Ignore if session closing
    }
  };
  const onUserState = (ev: unknown): void => {
    const st = (ev as { newState?: string } | undefined)?.newState;
    if (st === 'speaking') callerSpeaking = true;
    else if (st === 'listening') callerSpeaking = false;
  };
  const onTranscript = (ev: unknown): void => {
    const rec = ev as { transcript?: unknown; isFinal?: unknown } | undefined;
    if (typeof rec?.transcript !== 'string') return;
    const trimmed = rec.transcript.trim();
    if (rec.isFinal === true) {
      turnIndex += 1;
      preTightenedInterim = false;
      const wantsDetail = callerRequestedDetail(trimmed);
      if (wantsDetail) {
        setSessionRhythmCue(sessionId, null);
        restoreEndpointDelay();
      }
      // v30: Keep preflight rhythm cue byte-identical so LiveKit reuses preemptive Sonic-3.6 TTS!
      const preserveRhythmCue =
        !wantsDetail &&
        preShapedTurn !== null &&
        preShapedTurn.turnIndex === turnIndex &&
        preShapedTurn.wantsDetail === wantsDetail;
      preShapedTurn = null;
      const shaped = applySpeculativeTurnShape({
        session: epSession,
        sessionId,
        transcript: trimmed,
        personaId: epSession.userData?.personaId ?? 'ferni',
        turnIndex,
        preserveRhythmCue,
        env,
      });
      onShape?.(shaped);
      return;
    }
    // If an ongoing multi-sentence turn requests explicit detail ("three gift ideas..."),
    // immediately clear any earlier short-turn cue and restore base endpointing delay.
    if (callerRequestedDetail(trimmed)) {
      setSessionRhythmCue(sessionId, null);
      restoreEndpointDelay();
      preShapedTurn = { turnIndex: turnIndex + 1, wantsDetail: true };
      return;
    }
    if (!callerSpeaking && canPreShapeInterim(trimmed, preTightenedInterim, epSession, sessionId)) {
      preTightenedInterim = true;
      const nextTurn = turnIndex + 1;
      applySpeculativeTurnShape({
        session: epSession,
        sessionId,
        transcript: trimmed,
        personaId: epSession.userData?.personaId ?? 'ferni',
        turnIndex: nextTurn,
        env,
      });
      preShapedTurn = { turnIndex: nextTurn, wantsDetail: false };
    }
  };
  const onAgentState = (ev: unknown): void => {
    const st = (ev as { newState?: string } | undefined)?.newState;
    if (st === 'speaking') {
      preTightenedInterim = false;
      restoreEndpointDelay();
    }
  };
  sessionWithEvents.on?.('user_state_changed', onUserState);
  sessionWithEvents.on?.('user_input_transcribed', onTranscript);
  sessionWithEvents.on?.('agent_state_changed', onAgentState);
  sessionEventHandlers.push(
    { event: 'user_state_changed', handler: onUserState },
    { event: 'user_input_transcribed', handler: onTranscript },
    { event: 'agent_state_changed', handler: onAgentState }
  );
  return () => undefined;
}
